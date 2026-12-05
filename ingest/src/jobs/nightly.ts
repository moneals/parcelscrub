/**
 * `ingest-nightly` (cron 0 7 * * * UTC, 2 h): reference refresh (footprints / PLUTO / PAD / LPC / LL84 /
 * LL97 list), recompute, sitemap shards, Local Law 60/30-day reminders, raw/ retention → Cool tier,
 * row-count reconciliation.
 */
import type { IngestServices } from '../services/registry.js';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { byOrder, DATASETS } from '../registry/datasets.js';
import { backfillDataset } from './backfill.js';
import { postProcess } from './delta.js';
import { buildSitemaps } from '../sitemaps/build.js';
import { sendLocalLawReminders } from '../watchdog/reminders.js';
import { markDirty } from './load.js';

const RAW_COOL_AFTER_DAYS = 30;

/**
 * LL97 Covered Buildings List — published by DOB as an annual XLSX on nyc.gov (not Socrata, plan R7).
 * STUB: expects a CSV export at LL97_COVERED_LIST_URL with a `bbl` column. TODO: parse the XLSX directly.
 */
export async function refreshLl97Covered(s: IngestServices): Promise<number> {
  const url = process.env.LL97_COVERED_LIST_URL;
  if (!url) {
    s.log.warn('LL97_COVERED_LIST_URL not set — skipping LL97 covered list refresh');
    return 0;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`LL97 list download failed: ${res.status}`);
  const lines = (await res.text()).split(/\r?\n/);
  const header = (lines.shift() ?? '').toLowerCase().split(',');
  const idx = header.findIndex((h) => h.includes('bbl'));
  if (idx < 0) throw new Error('LL97 list has no BBL column');
  const bbls = [...new Set(lines.map((l) => l.split(',')[idx]?.replace(/\D/g, '')).filter((b): b is string => /^[1-5]\d{9}$/.test(b ?? '')))];
  const col = s.db.collection<{ _id: string; refreshedAt: string }>(COLLECTIONS.ll97Covered);
  const refreshedAt = new Date().toISOString();
  for (let i = 0; i < bbls.length; i += 1000) {
    await col.bulkWrite(
      bbls.slice(i, i + 1000).map((b) => ({ updateOne: { filter: { _id: b }, update: { $set: { refreshedAt } }, upsert: true } })),
      { ordered: false },
    );
  }
  await col.deleteMany({ refreshedAt: { $ne: refreshedAt } });
  const bins = await s.db.collection(COLLECTIONS.buildings).distinct('_id', { bbl: { $in: bbls } });
  await markDirty(s.db, bins.map(String), 'll97-list');
  return bbls.length;
}

export async function coolOldRawBlobs(s: IngestServices): Promise<number> {
  const container = s.blob.getContainerClient('raw');
  if (!(await container.exists())) return 0;
  const cutoff = Date.now() - RAW_COOL_AFTER_DAYS * 86_400_000;
  let moved = 0;
  for await (const b of container.listBlobsFlat()) {
    if (b.properties.accessTier !== 'Cool' && (b.properties.lastModified?.getTime() ?? Date.now()) < cutoff) {
      try {
        await container.getBlobClient(b.name).setAccessTier('Cool');
        moved++;
      } catch (err) {
        s.log.debug({ err, blob: b.name }, 'setAccessTier not supported (Azurite?)');
      }
    }
  }
  return moved;
}

/** Compare Socrata row counts with what we hold (logged; alerting via App Insights). */
export async function reconcileCounts(s: IngestServices): Promise<void> {
  const state = s.db.collection<{ _id: string }>(COLLECTIONS.ingestState);
  for (const ds of DATASETS.filter((d) => d.schedule === 'delta')) {
    try {
      const url = `https://${s.config.socrataDomain}/resource/${ds.id}.json?$select=count(*) as n${ds.where ? `&$where=${encodeURIComponent(ds.where)}` : ''}`;
      const res = await fetch(url, { headers: s.config.socrataAppToken ? { 'X-App-Token': s.config.socrataAppToken } : {} });
      if (!res.ok) continue;
      const [{ n }] = (await res.json()) as Array<{ n: string }>;
      await state.updateOne({ _id: ds.id }, { $set: { sourceRowCount: Number(n), reconciledAt: new Date().toISOString() } });
    } catch (err) {
      s.log.warn({ err, dataset: ds.id }, 'reconcile failed');
    }
  }
}

export async function runNightly(s: IngestServices): Promise<void> {
  const log = s.log.child({ job: 'nightly' });
  // ingest-nightly replicaTimeout is 2 h; leave time for sitemaps, reminders and retention after recompute.
  const recomputeDeadline = Date.now() + 90 * 60_000;
  for (const ds of DATASETS.filter((d) => d.schedule === 'nightly').sort(byOrder)) {
    try {
      await backfillDataset(s, ds);
    } catch (err) {
      log.error({ err, dataset: ds.id }, 'reference refresh failed');
    }
  }
  await refreshLl97Covered(s).catch((err: unknown) => log.error({ err }, 'LL97 list refresh failed'));
  await postProcess(s, recomputeDeadline);
  await buildSitemaps(s.db, s.blob, s.config.publicBaseUrl, log);
  await sendLocalLawReminders(s.db, s.email, s.config.publicBaseUrl, log);
  log.info({ cooled: await coolOldRawBlobs(s) }, 'raw retention');
  await reconcileCounts(s);
  log.info('nightly finished');
}
