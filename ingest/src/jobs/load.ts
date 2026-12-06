/**
 * Shared load pipeline: rows → normalizer → unordered bulkWrite (1,000/batch, upsert) → dirty_bins.
 * Idempotent: every op is an upsert keyed on a deterministic `_id`, so re-runs converge.
 */
import { createHash } from 'node:crypto';
import type { AnyBulkWriteOperation, Db } from 'mongodb';
import { COLLECTIONS, type CollectionName } from '../../../shared/db/collections.js';
import type { Row, StrDoc, NormalizedOp } from '../normalize/common.js';
import { stableStringify } from '../../../shared/domain/stable.js';
import type { DatasetDef } from '../registry/datasets.js';
import { resolveLotComplaints } from '../pad/resolveBin.js';
import type { Logger } from 'pino';

export interface LoadStats {
  rowsRead: number;
  opsWritten: number;
  dirtyBins: number;
  /** Ops skipped because the stored content hash already matched. */
  unchanged: number;
}

// "command timeout" is Cosmos vCore's ExceededTimeLimit (code 50), raised when concurrent writers hold the same locks.
const TRANSIENT = /deadlock|could not acquire lock|write ?conflict|too many requests|\b429\b|ECONNRESET|socket|timed out|command timeout|ExceededTimeLimit/i;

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

type PendingOp = Pick<NormalizedOp, 'op' | 'dirtyBins' | 'dirtyBbls'>;

/** Ops whose effect can be compared against a stored per-dataset hash: `$set` updates keyed by `_id` or `bbl`. */
function trackable(op: AnyBulkWriteOperation<StrDoc>) {
  const u = 'updateOne' in op ? op.updateOne : 'updateMany' in op ? op.updateMany : undefined;
  if (!u || Array.isArray(u.update)) return null;
  const keys = Object.keys(u.filter);
  const keyField = keys[0];
  const keyValue = (u.filter as Record<string, unknown>)[keyField];
  if (keys.length !== 1 || (keyField !== '_id' && keyField !== 'bbl') || typeof keyValue !== 'string') return null;
  const update = u.update as { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> };
  if (Object.keys(update).some((k) => k !== '$set' && k !== '$setOnInsert')) return null;
  return { keyField, keyValue, update, upsert: 'upsert' in u && !!u.upsert };
}

/** Content hash of what an op sets (ignoring the volatile `updatedAt` and insert-only defaults). */
export function contentHash(set: Record<string, unknown> = {}): string {
  const { updatedAt: _ignored, ...rest } = set;
  return createHash('sha1').update(stableStringify(rest)).digest('hex').slice(0, 16);
}

export class BatchLoader {
  private pending = new Map<CollectionName, PendingOp[]>();
  private bins = new Set<string>();
  private bbls = new Set<string>();
  readonly stats: LoadStats = { rowsRead: 0, opsWritten: 0, dirtyBins: 0, unchanged: 0 };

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
      list.push(n);
      this.pending.set(n.collection, list);
      if (list.length >= this.batchSize) await this.flushCollection(n.collection);
    }
  }

  /**
   * Drops ops that would not change anything, so re-loading identical source rows (nightly full refreshes,
   * re-runs) neither rewrites documents nor marks their BINs dirty. Each tracked op stamps `_h.<datasetId>` with
   * the hash of what it sets; an op is kept only if a target document is missing (upsert) or holds another hash.
   */
  private async dropUnchanged(name: CollectionName, items: PendingOp[]): Promise<PendingOp[]> {
    const hashField = `_h.${this.ds.id}`;
    const keep: PendingOp[] = [];
    const groups = new Map<string, Map<string, Array<{ item: PendingOp; hash: string; upsert: boolean }>>>();
    for (const item of items) {
      const t = item.dirtyBins.length || item.dirtyBbls?.length ? trackable(item.op) : null;
      if (!t) {
        keep.push(item);
        continue;
      }
      const hash = contentHash(t.update.$set);
      t.update.$set = { ...t.update.$set, [hashField]: hash };
      const byValue = groups.get(t.keyField) ?? new Map();
      groups.set(t.keyField, byValue);
      byValue.set(t.keyValue, [...(byValue.get(t.keyValue) ?? []), { item, hash, upsert: t.upsert }]);
    }
    for (const [keyField, byValue] of groups) {
      const docs = await withWriteRetry(() =>
        this.db
          .collection<StrDoc>(name)
          .find({ [keyField]: { $in: [...byValue.keys()] } }, { projection: { [keyField]: 1, [hashField]: 1 } })
          .toArray(),
      );
      const stored = new Map<string, Array<string | undefined>>();
      for (const d of docs) {
        const k = String((d as Record<string, unknown>)[keyField]);
        stored.set(k, [...(stored.get(k) ?? []), (d as { _h?: Record<string, string> })._h?.[this.ds.id]]);
      }
      for (const [value, entries] of byValue) {
        const hashes = stored.get(value) ?? [];
        for (const e of entries) {
          const changed = hashes.length === 0 ? e.upsert : hashes.some((h) => h !== e.hash);
          if (changed) keep.push(e.item);
          else this.stats.unchanged++;
        }
      }
    }
    return keep;
  }

  private async flushCollection(name: CollectionName): Promise<void> {
    const items = this.pending.get(name);
    if (!items?.length) return;
    this.pending.set(name, []);
    const changed = await this.dropUnchanged(name, items);
    if (!changed.length) return;
    const r = await withWriteRetry(() => this.db.collection<StrDoc>(name).bulkWrite(changed.map((i) => i.op), { ordered: false }));
    this.stats.opsWritten += r.upsertedCount + r.modifiedCount + r.insertedCount;
    for (const i of changed) {
      i.dirtyBins.forEach((b) => this.bins.add(b));
      i.dirtyBbls?.forEach((b) => this.bbls.add(b));
    }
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
