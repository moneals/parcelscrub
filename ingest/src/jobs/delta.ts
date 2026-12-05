/**
 * `ingest-delta` (cron 0 * * * *, 45 min): SODA `:updated_at > watermark` → upsert → dirty_bins →
 * recompute bin_summaries → Watchdog diff → ACS alerts → Cloudflare purge-by-URL.
 */
import type { IngestServices } from '../services/registry.js';
import { sodaPages } from '../socrata/soda.js';
import { byOrder, DATASETS, type DatasetDef } from '../registry/datasets.js';
import { BatchLoader } from './load.js';
import { stateCollection } from './backfill.js';
import { recomputeDirty, type SummaryChange } from '../summaries/recompute.js';
import { sendWatchdogAlerts } from '../watchdog/alerts.js';
import { buildingUrls } from '../cdn/purge.js';

const DELTA_BUDGET_MS = 40 * 60_000;
/** ingest-delta replicaTimeout is 45 min; stop starting recompute batches with a margin to spare. */
const DELTA_JOB_BUDGET_MS = 43 * 60_000;

export async function deltaDataset(s: IngestServices, ds: DatasetDef, deadline: number): Promise<number> {
  const log = s.log.child({ job: 'delta', dataset: ds.id });
  const state = stateCollection(s.db);
  const current = await state.findOne({ _id: ds.id });
  if (!current?.watermark) {
    log.warn('no watermark — run `backfill` for this dataset first; skipping');
    return 0;
  }
  const loader = new BatchLoader(s.db, ds, s.config.batchSize, log);
  let watermark = current.watermark;
  for await (const page of sodaPages({
    domain: s.config.socrataDomain,
    datasetId: ds.id,
    appToken: s.config.socrataAppToken,
    watermark,
    where: ds.where,
    watermarkField: ds.strategy === 'business-date' ? ds.businessDateField : undefined,
  })) {
    for (const row of page.rows) await loader.add(row);
    await loader.flush();
    if (page.maxWatermark && page.maxWatermark > watermark) {
      watermark = page.maxWatermark;
      await state.updateOne({ _id: ds.id }, { $set: { watermark } }); // checkpoint per page
    }
    if (Date.now() > deadline) {
      log.warn('time budget reached — resuming next run from checkpoint');
      break;
    }
  }
  await state.updateOne(
    { _id: ds.id },
    { $set: { lastRunAt: new Date().toISOString() }, $inc: { rowsUpserted: loader.stats.opsWritten } },
  );
  log.info({ ...loader.stats, watermark }, 'delta complete');
  return loader.stats.rowsRead;
}

/** Recompute → alerts → purge, per batch (shared by delta, nightly and `recompute`). Returns the changed-BIN count. */
export async function postProcess(s: IngestServices, deadline?: number): Promise<number> {
  return recomputeDirty(s.db, s.config.recomputeBatchSize, s.log.child({ job: 'recompute' }), {
    deadline,
    onBatch: async (changes) => {
      await sendWatchdogAlerts(s.db, changes, s.email, s.config.publicBaseUrl, s.log.child({ job: 'watchdog' }));
      await s.cdn.purgeUrls(changes.flatMap((c) => buildingUrls(s.config.publicBaseUrl, c.bin, c.slug)));
    },
  });
}

export async function runDelta(s: IngestServices, only?: string): Promise<void> {
  const started = Date.now();
  const deadline = started + DELTA_BUDGET_MS;
  const list = DATASETS.filter((d) => d.schedule === 'delta' && (!only || d.id === only)).sort(byOrder);
  for (const ds of list) {
    if (Date.now() > deadline) break;
    try {
      await deltaDataset(s, ds, deadline);
    } catch (err) {
      // One failing dataset must not block the others; watermark stays at the last checkpoint.
      s.log.error({ err, dataset: ds.id }, 'delta failed');
    }
  }
  const changedBins = await postProcess(s, started + DELTA_JOB_BUDGET_MS);
  s.log.info({ changedBins }, 'delta run finished');
}
