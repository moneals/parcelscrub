/**
 * `ingest-nightly` (cron 0 7 * * * UTC, 2 h): LL97 Covered Buildings List, violation codes, recompute, sitemap
 * shards, Local Law 60/30-day reminders, raw/ retention → Cool tier, row-count reconciliation, then the reference
 * refresh (footprints / PLUTO / PAD / LPC / LL84).
 */
import type { IngestServices } from '../services/registry.js';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { byOrder, DATASETS } from '../registry/datasets.js';
import { backfillDataset } from './backfill.js';
import { postProcess } from './delta.js';
import { buildSitemaps } from '../sitemaps/build.js';
import { sendLocalLawReminders } from '../watchdog/reminders.js';
import { markDirty, withWriteRetry } from './load.js';
import { discoverCblUrl, downloadCbl, parseCbl } from '../ll97/cbl.js';
import { buildViolationCodes, loadCodeLabels } from '../codes/build.js';

const RAW_COOL_AFTER_DAYS = 30;

/**
 * LL97 Covered Buildings List — DOB's annual XLSX on nyc.gov (not Socrata). The newest workbook is discovered on the
 * LL97 page; `LL97_COVERED_LIST_URL` overrides the link. Stored per BBL with the compliance pathway.
 */
export async function refreshLl97Covered(s: IngestServices): Promise<number> {
  const url = process.env.LL97_COVERED_LIST_URL || (await discoverCblUrl());
  const entries = await parseCbl(await downloadCbl(url));
  if (entries.length < 1_000) throw new Error(`LL97 list looks truncated (${entries.length} BBLs from ${url})`);
  const bbls = entries.map((e) => e.bbl);
  const col = s.db.collection<{ _id: string; pathway?: number; refreshedAt: string }>(COLLECTIONS.ll97Covered);
  const refreshedAt = new Date().toISOString();
  for (let i = 0; i < entries.length; i += 1000) {
    const batch = entries.slice(i, i + 1000);
    await withWriteRetry(() =>
      col.bulkWrite(
        batch.map((e) => ({ updateOne: { filter: { _id: e.bbl }, update: { $set: { pathway: e.pathway, refreshedAt } }, upsert: true } })),
        { ordered: false },
      ),
    );
  }
  await col.deleteMany({ refreshedAt: { $ne: refreshedAt } });
  // Covered status lives in each BIN's summary: mark the list's buildings dirty (recompute is hash-gated).
  for (let i = 0; i < bbls.length; i += 5_000) {
    const bins = await s.db.collection(COLLECTIONS.buildings).distinct('_id', { bbl: { $in: bbls.slice(i, i + 5_000) } });
    await markDirty(s.db, bins.map(String), 'll97-list');
  }
  s.log.info({ url, covered: entries.length }, 'LL97 covered list refreshed');
  return entries.length;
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
  // ingest-nightly replicaTimeout is 2 h. Short, user-visible steps run first; the reference refresh (multi-hour
  // on a cold cache, minutes once content hashes match) runs last so a timeout only cuts it short.
  const start = Date.now();
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      log.error({ err }, `${name} failed`);
    }
  };
  await step('LL97 list refresh', () => refreshLl97Covered(s));
  await step('violation codes build', async () => buildViolationCodes(s.db, log, await loadCodeLabels(s)));
  await step('recompute', () => postProcess(s, start + 45 * 60_000));
  await step('sitemaps', () => buildSitemaps(s.db, s.blob, s.config.publicBaseUrl, log));
  await step('Local Law reminders', () => sendLocalLawReminders(s.db, s.email, s.config.publicBaseUrl, log));
  await step('raw retention', async () => log.info({ cooled: await coolOldRawBlobs(s) }, 'raw retention'));
  await step('row-count reconciliation', () => reconcileCounts(s));
  for (const ds of DATASETS.filter((d) => d.schedule === 'nightly').sort(byOrder)) {
    await step(`reference refresh ${ds.id}`, () => backfillDataset(s, ds));
  }
  log.info('nightly finished');
}
