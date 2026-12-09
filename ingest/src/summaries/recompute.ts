/**
 * Per-BIN summary recompute: drains `dirty_bins` in batches, loads each BIN's records, computes the summary
 * (pure `computeSummary`), writes `bin_summaries`, and returns the BINs whose `summaryHash` changed
 * (input to Watchdog diff + Cloudflare purge).
 */
import type { Db } from 'mongodb';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import type {
  BinSummary,
  Building,
  Certificate,
  Complaint,
  LlFiling,
  PermitJob,
  Violation,
} from '../../../shared/types/entities.js';
import { computeSummary } from './compute.js';
import type { Logger } from 'pino';

export interface SummaryChange {
  bin: string;
  slug?: string;
  before: BinSummary | null;
  after: BinSummary;
}

function groupBy<T>(rows: T[], key: (r: T) => string | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    const list = m.get(k) ?? [];
    list.push(r);
    m.set(k, list);
  }
  return m;
}

export async function recomputeBins(db: Db, bins: string[], today = new Date()): Promise<SummaryChange[]> {
  if (bins.length === 0) return [];
  const C = COLLECTIONS;
  const buildings = await db.collection<Building>(C.buildings).find({ _id: { $in: bins } }).toArray();
  const bbls = [...new Set(buildings.map((b) => b.bbl))];
  const [violations, permits, complaints, lotComplaints, filings, certificates, before, covered] = await Promise.all([
    db.collection<Violation>(C.violations).find({ bin: { $in: bins } }, { projection: { raw: 0 } }).toArray(),
    db.collection<PermitJob>(C.permitsJobs).find({ bin: { $in: bins } }).toArray(),
    db.collection<Complaint>(C.complaints).find({ bin: { $in: bins } }).toArray(),
    db.collection<Complaint>(C.complaints).find({ bbl: { $in: bbls }, binResolution: 'lot', bin: { $exists: false } }).toArray(),
    db.collection<LlFiling>(C.llFilings).find({ bin: { $in: bins } }).toArray(),
    db.collection<Certificate>(C.certificates).find({ bin: { $in: bins } }).toArray(),
    db.collection<BinSummary>(C.binSummaries).find({ _id: { $in: bins } }).toArray(),
    db.collection<{ _id: string; pathway?: number }>(C.ll97Covered).find({ _id: { $in: bbls } }, { projection: { _id: 1, pathway: 1 } }).toArray(),
  ]);

  const vBy = groupBy(violations, (r) => r.bin);
  const pBy = groupBy(permits, (r) => r.bin);
  const cBy = groupBy(complaints, (r) => r.bin);
  const lotBy = groupBy(lotComplaints, (r) => r.bbl);
  const fBy = groupBy(filings, (r) => r.bin);
  const coBy = groupBy(certificates, (r) => r.bin);
  const beforeBy = new Map(before.map((s) => [s._id, s]));
  const coveredBy = new Map(covered.map((c) => [c._id, c.pathway]));

  const changes: SummaryChange[] = [];
  const writes = buildings.map((building) => {
    const after = computeSummary({
      building,
      violations: vBy.get(building.bin) ?? [],
      permits: pBy.get(building.bin) ?? [],
      complaints: [...(cBy.get(building.bin) ?? []), ...(lotBy.get(building.bbl) ?? [])],
      filings: fBy.get(building.bin) ?? [],
      certificates: coBy.get(building.bin) ?? [],
      ll97Covered: coveredBy.has(building.bbl),
      ll97Pathway: coveredBy.get(building.bbl),
      today,
    });
    const prev = beforeBy.get(building.bin) ?? null;
    if (!prev || prev.summaryHash !== after.summaryHash) changes.push({ bin: building.bin, slug: building.slug, before: prev, after });
    return { replaceOne: { filter: { _id: building.bin }, replacement: after, upsert: true } };
  });
  if (writes.length) await db.collection<BinSummary>(C.binSummaries).bulkWrite(writes, { ordered: false });

  // Fill primary address from AKAs when PLUTO had none.
  const noAddress = buildings.filter((b) => !b.address?.houseNo && b.akas?.length);
  for (const b of noAddress) {
    const [houseNo, ...rest] = b.akas[0].label.split(' ');
    await db.collection<Building>(C.buildings).updateOne(
      { _id: b._id },
      { $set: { address: { houseNo, street: rest.join(' ').toUpperCase(), zip: '', norm: b.akas[0].norm } } },
    );
  }
  return changes;
}

export interface RecomputeOptions {
  /** Stop starting new batches after this epoch ms (remaining dirty BINs are picked up by the next run). */
  deadline?: number;
  /** Runs after each batch is recomputed and before its dirty entries are cleared (alerts, CDN purge). */
  onBatch?: (changes: SummaryChange[]) => Promise<void>;
  /**
   * Throttle for the shared cluster: after each batch, pause for `pauseRatio` × the batch's duration (capped at
   * 30 s). 0.5 ≈ two-thirds of the database load of running flat out; 0 disables pausing.
   */
  pauseRatio?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Drain dirty_bins (TTL 7 d) in batches. Each batch is recomputed, handed to `onBatch`, then cleared, so a job that
 * hits its timeout never loses alerts for work it already did and memory stays bounded. Returns the changed count.
 */
export async function recomputeDirty(db: Db, batchSize: number, log: Logger, opts: RecomputeOptions = {}): Promise<number> {
  let changed = 0;
  const dirty = db.collection<{ _id: string }>(COLLECTIONS.dirtyBins);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (;;) {
    if (opts.deadline && Date.now() > opts.deadline) {
      log.warn({ changed }, 'recompute time budget reached — remaining dirty BINs carry over to the next run');
      break;
    }
    const started = Date.now();
    const batch = await dirty.find({}, { projection: { _id: 1 } }).limit(batchSize).toArray();
    if (batch.length === 0) break;
    const bins = batch.map((d) => d._id);
    const changes = await recomputeBins(db, bins);
    await opts.onBatch?.(changes);
    await dirty.deleteMany({ _id: { $in: bins } });
    changed += changes.length;
    log.info({ processed: bins.length, changed: changes.length }, 'recompute batch');
    if (opts.pauseRatio && opts.pauseRatio > 0) await sleep(Math.min(30_000, (Date.now() - started) * opts.pauseRatio));
  }
  return changed;
}
