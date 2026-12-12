/** `ingest-backfill` (manual, parallelism 4, 8 h): Socrata bulk CSV → Blob raw/ → stream-parse → bulkWrite. */
import type { Db } from 'mongodb';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import type { IngestState } from '../../../shared/types/entities.js';
import type { IngestServices } from '../services/registry.js';
import { openBulkCsv } from '../socrata/bulk.js';
import { byOrder, DATASETS, getDataset, type DatasetDef } from '../registry/datasets.js';
import { BatchLoader, schemaHash } from './load.js';

/** Socrata floating timestamp (no zone) used for `:updated_at` comparisons. */
export const socrataTimestamp = (d = new Date()) => d.toISOString().slice(0, 23);

export function stateCollection(db: Db) {
  return db.collection<IngestState>(COLLECTIONS.ingestState);
}

const CHECKPOINT_ROWS = 100_000;
/** In-process recoveries from transient database outages (a Cosmos tier change is ~3 min) before giving up. */
const MAX_RECOVERIES = 8;
const RECOVERY_WAIT_MS = 60_000;
/** NYC Open Data outages outlast the per-page retries (~1 min); one on 2026-12-06 returned 503/429 for ~90 min. */
const MAX_SOURCE_RECOVERIES = 24;
const SOURCE_RECOVERY_WAIT_MS = 5 * 60_000;
const TRANSIENT_DB =
  /unexpected internal error|ECONNRESET|ECONNREFUSED|socket|timed out|command timeout|ExceededTimeLimit|not primary|server selection|topology/i;
const SOURCE_OUTAGE = /^Bulk page failed .*(HTTP (429|5\d\d)|fetch failed|ECONNRESET|ETIMEDOUT|socket|terminated)/i;

export const querySignature = (ds: Pick<DatasetDef, 'bulkSelect' | 'where'>) => `${ds.bulkSelect ?? '*'}|${ds.where ?? ''}`;

export function isTransientDbFailure(err: unknown): boolean {
  const e = err as { name?: string; message?: string };
  return Boolean(e?.name?.startsWith('Mongo') && TRANSIENT_DB.test(`${e.name} ${e.message ?? ''}`));
}

/** Socrata rate limiting / server errors / dropped connections that survived fetchPage's own retries. */
export function isSourceOutage(err: unknown): boolean {
  return err instanceof Error && SOURCE_OUTAGE.test(err.message);
}

/** Where a (re)started backfill begins: the saved cursor when the previous run of the same query did not finish. */
export function resumePoint(prev: IngestState | null, ds: DatasetDef): { cursor: string | null; rowsDone: number; startedAt: string | null } {
  const b = prev?.backfill;
  if (b && b.status !== 'done' && b.cursor && b.signature === querySignature(ds)) {
    return { cursor: b.cursor, rowsDone: b.rowsDone ?? 0, startedAt: b.startedAt ?? null };
  }
  return { cursor: null, rowsDone: 0, startedAt: null };
}

export async function backfillDataset(
  s: IngestServices,
  ds: DatasetDef,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<void> {
  const log = s.log.child({ job: 'backfill', dataset: ds.id });
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const state = stateCollection(s.db);
  const start = resumePoint(await state.findOne({ _id: ds.id }), ds);
  // Keep the interrupted run's start time so the delta watermark covers everything since the first page.
  const startedAt = start.startedAt ?? socrataTimestamp();
  let cursor = start.cursor;
  let rowsDone = start.rowsDone;
  if (cursor) log.info({ cursor, rowsDone }, 'resuming backfill from checkpoint');
  await state.updateOne(
    { _id: ds.id },
    {
      $set: {
        datasetId: ds.id,
        strategy: ds.strategy,
        'backfill.status': 'running',
        'backfill.startedAt': startedAt,
        'backfill.signature': querySignature(ds),
        ...(cursor ? {} : { 'backfill.rowsDone': 0 }),
      },
      ...(cursor ? {} : { $unset: { 'backfill.cursor': '' } }),
    },
    { upsert: true },
  );

  const checkpoint = async (c: string | null, rows: number) => {
    if (!c) return;
    await state.updateOne(
      { _id: ds.id },
      { $set: { 'backfill.cursor': c, 'backfill.rowsDone': rows, 'backfill.checkpointAt': new Date().toISOString() } },
    );
  };

  let dbRecoveries = 0;
  let sourceRecoveries = 0;
  for (;;) {
    const loader = new BatchLoader(s.db, ds, s.config.batchSize, log, s.config.writePauseMs);
    let bulk: Awaited<ReturnType<typeof openBulkCsv>> | null = null;
    try {
      bulk = await openBulkCsv({
        domain: s.config.socrataDomain,
        datasetId: ds.id,
        appToken: s.config.socrataAppToken,
        blob: s.blob,
        select: ds.bulkSelect,
        where: ds.where,
        startAfterId: cursor,
        // A resumed run archives its pages under their own prefix instead of overwriting page 00000….
        date: cursor ? `${startedAt.slice(0, 10)}/resume-${Date.now()}` : undefined,
      });
      for await (const row of bulk.rows) {
        await loader.add(row);
        if (loader.stats.rowsRead % CHECKPOINT_ROWS === 0) {
          await loader.flush();
          await checkpoint(bulk.cursor(), rowsDone + loader.stats.rowsRead);
          log.info({ rows: rowsDone + loader.stats.rowsRead }, 'progress');
        }
      }
      const stats = await loader.flush();
      await bulk.uploaded;
      const columns = await bulk.columns;
      await state.updateOne(
        { _id: ds.id },
        {
          $set: {
            watermark: startedAt,
            lastRunAt: new Date().toISOString(),
            rowsUpserted: rowsDone + stats.opsWritten,
            ...(columns.length ? { schemaHash: schemaHash(columns) } : {}),
            'backfill.status': 'done',
            'backfill.blobPath': bulk.blobPath,
            'backfill.finishedAt': new Date().toISOString(),
            'backfill.rowsDone': rowsDone + stats.rowsRead,
          },
          // The new watermark is a run start time, not a row position, so drop any old delta tie-breaker.
          $unset: { 'backfill.cursor': '', watermarkId: '' },
        },
      );
      log.info({ ...stats, resumedFrom: start.cursor ? start.rowsDone : 0 }, 'backfill complete');
      return;
    } catch (err) {
      // Rows read since the last checkpoint are re-read on resume (idempotent upserts).
      const db = isTransientDbFailure(err) && dbRecoveries < MAX_RECOVERIES;
      const source = !db && isSourceOutage(err) && sourceRecoveries < MAX_SOURCE_RECOVERIES;
      if (db || source) {
        if (db) dbRecoveries++;
        else sourceRecoveries++;
        log.warn(
          { err, dbRecoveries, sourceRecoveries, cursor },
          db ? 'database unavailable; waiting to resume from the last checkpoint' : 'NYC Open Data unavailable; waiting to resume from the last checkpoint',
        );
        await sleep(db ? RECOVERY_WAIT_MS : SOURCE_RECOVERY_WAIT_MS);
        const latest = await state.findOne({ _id: ds.id }).catch(() => null);
        cursor = latest?.backfill?.cursor ?? cursor;
        rowsDone = latest?.backfill?.rowsDone ?? rowsDone;
        continue;
      }
      await state.updateOne({ _id: ds.id }, { $set: { 'backfill.status': 'failed' } }).catch(() => undefined);
      throw err;
    }
  }
}

/** `backfill <datasetId|all|reference>[,…]` — each dataset is independent: a failure is logged, the rest still run. */
export async function runBackfill(s: IngestServices, target: string): Promise<void> {
  const resolve = (t: string): DatasetDef[] =>
    t === 'all'
      ? DATASETS.filter((d) => !d.optional).sort(byOrder)
      : t === 'reference'
        ? DATASETS.filter((d) => d.order < 10).sort(byOrder)
        : [getDataset(t)];
  const list = [...new Map(target.split(',').map((t) => t.trim()).filter(Boolean).flatMap(resolve).map((d) => [d.id, d])).values()];
  const failed: string[] = [];
  for (const ds of list) {
    try {
      await backfillDataset(s, ds);
    } catch (err) {
      s.log.error({ err, dataset: ds.id }, 'backfill failed; continuing with the next dataset');
      failed.push(ds.id);
    }
  }
  if (failed.length) throw new Error(`backfill failed for: ${failed.join(', ')}`);
}
