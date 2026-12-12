/**
 * `ingest-delta` (cron 0 *\/3 * * *, 30 min): SODA `:updated_at > watermark` → upsert → dirty_bins →
 * recompute bin_summaries → Watchdog diff → ACS alerts → Cloudflare purge-by-URL.
 * Runs are short and every 3 hours to limit load on the shared Mongo cluster.
 */
import type { IngestServices } from '../services/registry.js';
import { sodaPages } from '../socrata/soda.js';
import { byOrder, DATASETS, type DatasetDef } from '../registry/datasets.js';
import { BatchLoader } from './load.js';
import { stateCollection } from './backfill.js';
import { recomputeBins, recomputeDirty, type SummaryChange } from '../summaries/recompute.js';
import { sendWatchdogAlerts } from '../watchdog/alerts.js';
import { buildingUrls } from '../cdn/purge.js';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { DOB_OPEN_STATUS } from '../../../shared/domain/recordStatus.js';
import type { Violation } from '../../../shared/types/entities.js';

const DELTA_BUDGET_MS = 14 * 60_000;
/** Whole-run budget (replicaTimeout is 30 min); recompute stops starting new batches after this. */
const DELTA_JOB_BUDGET_MS = 20 * 60_000;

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
  let watermarkId = current.watermarkId;
  for await (const page of sodaPages({
    domain: s.config.socrataDomain,
    datasetId: ds.id,
    appToken: s.config.socrataAppToken,
    watermark,
    watermarkId,
    where: ds.where,
    watermarkField: ds.strategy === 'business-date' ? ds.businessDateField : undefined,
  })) {
    for (const row of page.rows) await loader.add(row);
    await loader.flush();
    watermark = page.cursor.watermark;
    watermarkId = page.cursor.id;
    await state.updateOne({ _id: ds.id }, { $set: { watermark, watermarkId } }); // checkpoint: last written row
    if (Date.now() > deadline) {
      log.warn('time budget reached — resuming next run from checkpoint');
      break;
    }
  }
  await state.updateOne(
    { _id: ds.id },
    { $set: { lastRunAt: new Date().toISOString() }, $inc: { rowsUpserted: loader.stats.opsWritten } },
  );
  log.info({ ...loader.stats, watermark, watermarkId }, 'delta complete');
  return loader.stats.rowsRead;
}

/** Watchdog alerts + Cloudflare purge for recomputed summaries. */
export async function afterRecompute(s: IngestServices, changes: SummaryChange[]): Promise<void> {
  await sendWatchdogAlerts(s.db, changes, s.email, s.config.publicBaseUrl, s.log.child({ job: 'watchdog' }));
  await s.cdn.purgeUrls(changes.flatMap((c) => buildingUrls(s.config.publicBaseUrl, c.bin, c.slug)));
}

/** Recompute → alerts → purge, per batch (shared by delta, nightly and `recompute`). Returns the changed-BIN count. */
export async function postProcess(s: IngestServices, deadline?: number): Promise<number> {
  return recomputeDirty(s.db, s.config.recomputeBatchSize, s.log.child({ job: 'recompute' }), {
    deadline,
    pauseRatio: s.config.recomputePauseRatio,
    maxRecords: s.config.recomputeMaxRecords,
    onBatch: (changes) => afterRecompute(s, changes),
  });
}

/**
 * One-off after a `dob.open` definition change (`rebaseline-dob-now`): recomputes every BIN with an open DOB NOW
 * Safety violation directly (not via dirty_bins, so it cannot race the scheduled delta). Watchdog drops the basis-change
 * delta (describeChanges), so subscribers are only alerted for real changes. Idempotent; safe to re-run.
 */
export async function rebaselineDobNow(s: IngestServices): Promise<number> {
  const log = s.log.child({ job: 'rebaseline-dob-now' });
  const bins = (await s.db
    .collection<Violation>(COLLECTIONS.violations)
    .distinct('bin', { source: 'dobsafety', status: DOB_OPEN_STATUS })) as string[];
  log.info({ bins: bins.length }, 'recomputing BINs with open DOB NOW Safety violations');
  let changed = 0;
  const size = s.config.recomputeBatchSize;
  for (let i = 0; i < bins.length; i += size) {
    const changes = await recomputeBins(s.db, bins.slice(i, i + size));
    await afterRecompute(s, changes);
    changed += changes.length;
    if ((i / size) % 20 === 0) log.info({ done: Math.min(i + size, bins.length), of: bins.length, changed }, 'progress');
  }
  log.info({ bins: bins.length, changed }, 'rebaseline complete');
  return changed;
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
