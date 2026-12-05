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

export async function backfillDataset(s: IngestServices, ds: DatasetDef): Promise<void> {
  const log = s.log.child({ job: 'backfill', dataset: ds.id });
  const startedAt = socrataTimestamp();
  const state = stateCollection(s.db);
  await state.updateOne(
    { _id: ds.id },
    { $set: { datasetId: ds.id, strategy: ds.strategy, 'backfill.status': 'running' } },
    { upsert: true },
  );
  try {
    const bulk = await openBulkCsv({
      domain: s.config.socrataDomain,
      datasetId: ds.id,
      appToken: s.config.socrataAppToken,
      blob: s.blob,
      select: ds.bulkSelect,
      where: ds.where,
    });
    const loader = new BatchLoader(s.db, ds, s.config.batchSize, log);
    for await (const row of bulk.rows) {
      await loader.add(row);
      if (loader.stats.rowsRead % 100_000 === 0) {
        await loader.flush();
        log.info({ rows: loader.stats.rowsRead }, 'progress');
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
          rowsUpserted: stats.opsWritten,
          schemaHash: schemaHash(columns),
          backfill: { status: 'done', blobPath: bulk.blobPath, finishedAt: new Date().toISOString() },
        },
      },
    );
    log.info({ ...stats }, 'backfill complete');
  } catch (err) {
    await state.updateOne({ _id: ds.id }, { $set: { 'backfill.status': 'failed' } });
    throw err;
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
