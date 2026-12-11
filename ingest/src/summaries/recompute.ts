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
import { computeSummary, since365, type Sr311Counts } from './compute.js';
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
  const lotFilter = { bbl: { $in: bbls }, binResolution: 'lot' as const, bin: { $exists: false } };
  // Without a hint the planner uses the bin index for `bin: { $exists: false }` and examines millions of unresolved rows.
  const lotHint = 'bbl_1_receivedAt_-1';
  // 311 rows are tens of millions and the summary only counts them: count server-side instead of loading them.
  const count311 = (match: Record<string, unknown>, by: '$bin' | '$bbl', hint?: string) =>
    db
      .collection<Complaint>(C.complaints)
      .aggregate<{ _id: string } & Sr311Counts>(
        [
          { $match: { ...match, source: '311' } },
          {
            $group: {
              _id: by,
              total: { $sum: 1 },
              last12mo: { $sum: { $cond: [{ $gte: ['$receivedAt', since365(today)] }, 1, 0] } },
            },
          },
        ],
        hint ? { hint } : {},
      )
      .toArray();
  const [violations, permits, complaints, lotComplaints, bin311, lot311, filings, certificates, before, covered] = await Promise.all([
    db.collection<Violation>(C.violations).find({ bin: { $in: bins } }, { projection: { raw: 0 } }).toArray(),
    db.collection<PermitJob>(C.permitsJobs).find({ bin: { $in: bins } }).toArray(),
    db.collection<Complaint>(C.complaints).find({ bin: { $in: bins }, source: { $ne: '311' } }).toArray(),
    db.collection<Complaint>(C.complaints).find({ ...lotFilter, source: { $ne: '311' } }, { hint: lotHint }).toArray(),
    count311({ bin: { $in: bins } }, '$bin'),
    count311(lotFilter, '$bbl', lotHint),
    db.collection<LlFiling>(C.llFilings).find({ bin: { $in: bins } }).toArray(),
    db.collection<Certificate>(C.certificates).find({ bin: { $in: bins } }).toArray(),
    db.collection<BinSummary>(C.binSummaries).find({ _id: { $in: bins } }).toArray(),
    db.collection<{ _id: string; pathway?: number }>(C.ll97Covered).find({ _id: { $in: bbls } }, { projection: { _id: 1, pathway: 1 } }).toArray(),
  ]);

  const vBy = groupBy(violations, (r) => r.bin);
  const pBy = groupBy(permits, (r) => r.bin);
  const cBy = groupBy(complaints, (r) => r.bin);
  const lotBy = groupBy(lotComplaints, (r) => r.bbl);
  const bin311By = new Map(bin311.map((r) => [r._id, r]));
  const lot311By = new Map(lot311.map((r) => [r._id, r]));
  const fBy = groupBy(filings, (r) => r.bin);
  const coBy = groupBy(certificates, (r) => r.bin);
  const beforeBy = new Map(before.map((s) => [s._id, s]));
  const coveredBy = new Map(covered.map((c) => [c._id, c.pathway]));

  const changes: SummaryChange[] = [];
  const writes = buildings.map((building) => {
    const b311 = bin311By.get(building.bin);
    const l311 = lot311By.get(building.bbl);
    const after = computeSummary({
      building,
      violations: vBy.get(building.bin) ?? [],
      permits: pBy.get(building.bin) ?? [],
      complaints: [...(cBy.get(building.bin) ?? []), ...(lotBy.get(building.bbl) ?? [])],
      sr311Counts: {
        total: (b311?.total ?? 0) + (l311?.total ?? 0),
        last12mo: (b311?.last12mo ?? 0) + (l311?.last12mo ?? 0),
      },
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
   * 30 s). 2 ≈ one-third of the database load of running flat out; 0 disables pausing.
   */
  pauseRatio?: number;
  /**
   * Cap on the stored `recordCount` total per batch, so a batch containing buildings with very large histories doesn't
   * spike the database. A building over the cap is processed on its own.
   */
  maxRecords?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Weight assumed for a BIN without a stored summary yet. */
const UNKNOWN_RECORD_WEIGHT = 100;

/** Longest prefix of `bins` whose stored record counts fit in `maxRecords` (always at least one BIN). */
export async function pickByRecordWeight(db: Db, bins: string[], maxRecords: number): Promise<{ bins: string[]; records: number }> {
  const docs = await db
    .collection<BinSummary>(COLLECTIONS.binSummaries)
    .find({ _id: { $in: bins } }, { projection: { _id: 1, recordCount: 1 } })
    .toArray();
  const weight = new Map(docs.map((d) => [d._id, d.recordCount ?? UNKNOWN_RECORD_WEIGHT]));
  const picked: string[] = [];
  let records = 0;
  for (const bin of bins) {
    const w = weight.get(bin) ?? UNKNOWN_RECORD_WEIGHT;
    if (picked.length && records + w > maxRecords) break;
    picked.push(bin);
    records += w;
  }
  return { bins: picked, records };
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
    // Unpicked BINs stay in dirty_bins and lead the next batch, so a heavy BIN is never skipped.
    const { bins, records } = opts.maxRecords
      ? await pickByRecordWeight(db, batch.map((d) => d._id), opts.maxRecords)
      : { bins: batch.map((d) => d._id), records: undefined };
    const changes = await recomputeBins(db, bins);
    await opts.onBatch?.(changes);
    await dirty.deleteMany({ _id: { $in: bins } });
    changed += changes.length;
    log.info({ processed: bins.length, records, changed: changes.length }, 'recompute batch');
    if (opts.pauseRatio && opts.pauseRatio > 0) await sleep(Math.min(30_000, (Date.now() - started) * opts.pauseRatio));
  }
  return changed;
}
