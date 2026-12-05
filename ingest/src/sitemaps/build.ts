/**
 * Sitemap index + 50k-URL gzip shards → Blob `sitemaps/` (served by api /api/sitemaps/{name}).
 * Issue shards include only indexable violations (plan R4 default rule).
 */
import { gzipSync } from 'node:zlib';
import type { BlobServiceClient } from '@azure/storage-blob';
import type { Db, Filter } from 'mongodb';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import type { Building, SitemapShard, SitemapType, Violation, ViolationCode } from '../../../shared/types/entities.js';
import { codePath, docIdToViolationId, issuePath } from '../../../shared/domain/slug.js';
import type { Logger } from 'pino';

export const URLS_PER_SHARD = 50_000;

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function urlsetXml(urls: Array<{ loc: string; lastmod?: string }>): string {
  const body = urls
    .map((u) => `<url><loc>${xmlEsc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
}

export function indexXml(shards: Array<{ loc: string; lastmod: string }>): string {
  const body = shards.map((s) => `<sitemap><loc>${xmlEsc(s.loc)}</loc><lastmod>${s.lastmod.slice(0, 10)}</lastmod></sitemap>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</sitemapindex>`;
}

export function indexableViolationFilter(today = new Date()): Filter<Violation> {
  const fiveYearsAgo = new Date(today.getTime() - 5 * 365 * 86_400_000).toISOString().slice(0, 10);
  return {
    $or: [
      { status: { $not: /^(closed|resolved|dismissed|paid|cured|rescinded)/i } },
      { penaltyUsd: { $gte: 1000 } },
      { source: 'hpd', class: { $in: ['B', 'C'] }, issueDate: { $gte: fiveYearsAgo } },
    ],
  };
}

export async function buildSitemaps(db: Db, blob: BlobServiceClient, base: string, log: Logger): Promise<number> {
  const container = blob.getContainerClient('sitemaps');
  await container.createIfNotExists();
  const now = new Date().toISOString();
  const shards: SitemapShard[] = [];

  async function writeShards(type: SitemapType, urls: AsyncIterable<{ loc: string; lastmod?: string }>) {
    let buf: Array<{ loc: string; lastmod?: string }> = [];
    let n = 0;
    const flush = async () => {
      if (!buf.length) return;
      const name = `${type}-${n}.xml.gz`;
      await container.getBlockBlobClient(name).uploadData(gzipSync(urlsetXml(buf)), {
        blobHTTPHeaders: { blobContentType: 'application/gzip' },
      });
      shards.push({ _id: `${type}-${n}`, type, n, urlCount: buf.length, lastmod: now, blobPath: `sitemaps/${name}` });
      n++;
      buf = [];
    };
    for await (const u of urls) {
      buf.push(u);
      if (buf.length >= URLS_PER_SHARD) await flush();
    }
    await flush();
  }

  await writeShards(
    'building',
    (async function* () {
      const cur = db
        .collection<Building>(COLLECTIONS.buildings)
        .find({ address: { $exists: true } }, { projection: { _id: 1, slug: 1, updatedAt: 1 } })
        .sort({ _id: 1 });
      for await (const b of cur) yield { loc: `${base}/building/${b._id}/${b.slug}`, lastmod: b.updatedAt };
    })(),
  );
  await writeShards(
    'issue',
    (async function* () {
      const cur = db
        .collection<Violation>(COLLECTIONS.violations)
        .find(indexableViolationFilter(), { projection: { _id: 1, updatedAt: 1 } })
        .sort({ _id: 1 });
      for await (const v of cur) yield { loc: `${base}${issuePath(docIdToViolationId(v._id))}`, lastmod: v.updatedAt };
    })(),
  );
  await writeShards(
    'code',
    (async function* () {
      for (const law of ['ll11', 'll126', 'll152', 'll97']) yield { loc: `${base}/issue/local-law/${law}` };
      const cur = db.collection<ViolationCode>(COLLECTIONS.violationCodes).find({}, { projection: { _id: 1 } });
      for await (const c of cur) yield { loc: `${base}${codePath(c._id)}` };
    })(),
  );

  await container
    .getBlockBlobClient('sitemap-index.xml')
    .uploadData(Buffer.from(indexXml(shards.map((s) => ({ loc: `${base}/sitemaps/${s._id}.xml.gz`, lastmod: s.lastmod })))), {
      blobHTTPHeaders: { blobContentType: 'application/xml' },
    });

  const col = db.collection<SitemapShard>(COLLECTIONS.sitemapShards);
  await col.deleteMany({ _id: { $nin: shards.map((s) => s._id) } });
  if (shards.length) {
    await col.bulkWrite(shards.map((s) => ({ replaceOne: { filter: { _id: s._id }, replacement: s, upsert: true } })), { ordered: false });
  }
  log.info({ shards: shards.length, urls: shards.reduce((a, s) => a + s.urlCount, 0) }, 'sitemaps built');
  return shards.length;
}
