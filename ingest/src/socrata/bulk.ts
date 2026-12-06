/**
 * Socrata bulk backfill: streams a dataset as keyset-paged SODA CSV (`$order=:id`, `:id > last`), so a dropped
 * connection only re-fetches one page instead of a multi-GB export. Each page is retried with backoff and archived
 * gzip-compressed to Blob `raw/{id}/{date}/{page}.csv.gz` (audit / re-parse without re-downloading).
 * `/resource` CSV headers are SODA field names, which is what the normalizers read.
 */
import { gzipSync } from 'node:zlib';
import type { BlobServiceClient } from '@azure/storage-blob';
import { parse } from 'csv-parse/sync';
import type { Row } from '../normalize/common.js';

export interface BulkOptions {
  domain: string;
  datasetId: string;
  appToken?: string;
  blob: BlobServiceClient;
  date?: string;
  /** Columns to download (default all). Use it to skip heavy geometry columns. */
  select?: string;
  where?: string;
  pageSize?: number;
  retries?: number;
  /** Resume: only rows with `:id` greater than this (keyset order). */
  startAfterId?: string | null;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface BulkResult {
  rows: AsyncIterable<Row>;
  blobPath: string;
  /** Resolves when every raw page upload completes. */
  uploaded: Promise<void>;
  columns: Promise<string[]>;
  /** `:id` of the last row handed to the consumer; rows up to it are safe to checkpoint once written. */
  cursor(): string | null;
}

const ID = ':id';
const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;

export function pageUrl(o: BulkOptions, afterId: string | null, limit: number): string {
  const where = [o.where ? `(${o.where})` : '', afterId ? `${ID} > ${quote(afterId)}` : ''].filter(Boolean).join(' AND ');
  const q = new URLSearchParams({ $select: `${o.select ?? '*'},${ID}`, $order: ID, $limit: String(limit) });
  if (where) q.set('$where', where);
  return `https://${o.domain}/resource/${o.datasetId}.csv?${q}`;
}

async function fetchPage(o: BulkOptions, url: string): Promise<string> {
  const doFetch = o.fetchImpl ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = (o.retries ?? 5) + 1;
  let lastErr: unknown;
  let tried = 0;
  for (let i = 0; i < attempts; i++) {
    tried++;
    try {
      const res = await doFetch(url, { headers: o.appToken ? { 'X-App-Token': o.appToken } : {} });
      if (res.ok) return await res.text();
      lastErr = new Error(`HTTP ${res.status}`);
      if (res.status < 500 && res.status !== 429) break; // bad query — retrying won't help
    } catch (err) {
      lastErr = err; // dropped connection / reset mid-body
    }
    if (i < attempts - 1) await sleep(Math.min(60_000, 2_000 * 2 ** i));
  }
  throw new Error(`Bulk page failed for ${o.datasetId} after ${tried} attempt(s): ${String(lastErr)}`);
}

export async function openBulkCsv(opts: BulkOptions): Promise<BulkResult> {
  const pageSize = opts.pageSize ?? 50_000;
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const prefix = `${opts.datasetId}/${date}`;
  const container = opts.blob.getContainerClient('raw');
  await container.createIfNotExists();

  const uploads: Promise<unknown>[] = [];
  let resolveColumns: (c: string[]) => void = () => undefined;
  let rejectColumns: (e: unknown) => void = () => undefined;
  const columns = new Promise<string[]>((res, rej) => ((resolveColumns = res), (rejectColumns = rej)));
  // Callers only await these after a successful read; keep a failed load from becoming an unhandled rejection.
  columns.catch(() => undefined);
  const uploaded = columns.then(() => Promise.all(uploads)).then(() => undefined);
  uploaded.catch(() => undefined);

  let lastYielded: string | null = opts.startAfterId ?? null;

  async function* rows(): AsyncGenerator<Row> {
    let afterId: string | null = opts.startAfterId ?? null;
    let page = 0;
    try {
      for (;;) {
        const csv = await fetchPage(opts, pageUrl(opts, afterId, pageSize));
        const records = parse(csv, { bom: true, columns: true, relax_column_count: true }) as Row[];
        if (page === 0) resolveColumns(csv.slice(0, csv.indexOf('\n')).split(',').map((h) => h.replace(/"/g, '')).filter((h) => h !== ID));
        if (!records.length) break;
        uploads.push(
          container
            .getBlockBlobClient(`${prefix}/${String(page).padStart(5, '0')}.csv.gz`)
            .uploadData(gzipSync(csv), { blobHTTPHeaders: { blobContentType: 'application/gzip' } }),
        );
        page++;
        afterId = String(records[records.length - 1][ID]);
        for (const r of records) {
          const id = String(r[ID]);
          delete r[ID];
          yield r;
          lastYielded = id;
        }
        if (records.length < pageSize) break;
      }
      resolveColumns([]);
    } catch (err) {
      rejectColumns(err);
      throw err;
    }
  }

  return {
    rows: rows(),
    blobPath: `raw/${prefix}/`,
    uploaded,
    columns,
    cursor: () => lastYielded,
  };
}
