/**
 * Shared load pipeline: rows → normalizer → unordered bulkWrite (1,000/batch, upsert) → dirty_bins.
 * Idempotent: every op is an upsert keyed on a deterministic `_id`, so re-runs converge.
 */
import { createHash } from 'node:crypto';
import type { AnyBulkWriteOperation, Db } from 'mongodb';
import { COLLECTIONS, type CollectionName } from '../../../shared/db/collections.js';
import type { Row, StrDoc } from '../normalize/common.js';
import type { DatasetDef } from '../registry/datasets.js';
import { resolveLotComplaints } from '../pad/resolveBin.js';
import type { Logger } from 'pino';

export interface LoadStats {
  rowsRead: number;
  opsWritten: number;
  dirtyBins: number;
}

const TRANSIENT = /deadlock|could not acquire lock|write ?conflict|too many requests|\b429\b|ECONNRESET|socket|timed out/i;

/**
 * Retries a write on transient conflicts. Concurrent backfills upsert overlapping `dirty_bins` keys, which Cosmos
 * vCore can report as a lock deadlock; every op here is an idempotent upsert, so re-sending the batch is safe.
 */
export async function withWriteRetry<T>(fn: () => Promise<T>, attempts = 6, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const e = err as { message?: string; errorLabels?: string[]; errorLabelSet?: Set<string> };
      const transient =
        TRANSIENT.test(e.message ?? '') ||
        (e.errorLabels ?? [...(e.errorLabelSet ?? [])]).some((l) => /Transient|RetryableWrite/.test(l));
      if (!transient || i >= attempts) throw err;
      await sleep(Math.min(30_000, 500 * 2 ** i) * (0.5 + Math.random()));
    }
  }
}

export async function markDirty(db: Db, bins: Iterable<string>, reason: string): Promise<number> {
  // Sorted so concurrent writers lock keys in the same order.
  const unique = [...new Set(bins)].sort();
  if (unique.length === 0) return 0;
  const markedAt = new Date();
  for (let i = 0; i < unique.length; i += 1000) {
    await withWriteRetry(() =>
      db.collection<{ _id: string; reasons: string[]; markedAt: Date }>(COLLECTIONS.dirtyBins).bulkWrite(
        unique.slice(i, i + 1000).map((bin) => ({
          updateOne: { filter: { _id: bin }, update: { $addToSet: { reasons: reason }, $set: { markedAt } }, upsert: true },
        })),
        { ordered: false },
      ),
    );
  }
  return unique.length;
}

export class BatchLoader {
  private pending = new Map<CollectionName, AnyBulkWriteOperation<StrDoc>[]>();
  private bins = new Set<string>();
  private bbls = new Set<string>();
  readonly stats: LoadStats = { rowsRead: 0, opsWritten: 0, dirtyBins: 0 };

  constructor(
    private readonly db: Db,
    private readonly ds: DatasetDef,
    private readonly batchSize: number,
    private readonly log: Logger,
  ) {}

  async add(row: Row): Promise<void> {
    this.stats.rowsRead++;
    for (const n of this.ds.normalize(row)) {
      const list = this.pending.get(n.collection) ?? [];
      list.push(n.op);
      this.pending.set(n.collection, list);
      n.dirtyBins.forEach((b) => this.bins.add(b));
      n.dirtyBbls?.forEach((b) => this.bbls.add(b));
      if (list.length >= this.batchSize) await this.flushCollection(n.collection);
    }
  }

  private async flushCollection(name: CollectionName): Promise<void> {
    const ops = this.pending.get(name);
    if (!ops?.length) return;
    this.pending.set(name, []);
    const r = await withWriteRetry(() => this.db.collection<StrDoc>(name).bulkWrite(ops, { ordered: false }));
    this.stats.opsWritten += r.upsertedCount + r.modifiedCount + r.insertedCount;
  }

  async flush(): Promise<LoadStats> {
    for (const name of this.pending.keys()) await this.flushCollection(name);
    if (this.bbls.size) {
      for (const b of await resolveLotComplaints(this.db, [...this.bbls])) this.bins.add(b);
      this.bbls.clear();
    }
    this.stats.dirtyBins += await markDirty(this.db, this.bins, this.ds.id);
    this.bins.clear();
    this.log.debug({ dataset: this.ds.id, ...this.stats }, 'flushed');
    return this.stats;
  }
}

/** Column-set fingerprint — detects Socrata schema drift (plan R5). */
export function schemaHash(columns: string[]): string {
  return createHash('sha256').update([...columns].sort().join('|')).digest('hex').slice(0, 16);
}
