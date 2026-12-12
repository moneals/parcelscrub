/**
 * SODA incremental pulls (deltas): keyset-paged on `(:updated_at, :id)` — each page asks for rows after the last
 * row of the previous page, so neither same-timestamp groups split across pages nor rows that change mid-run are
 * skipped (no `$offset`). Sends X-App-Token when configured; retries 429/5xx with backoff.
 */
import type { Row } from '../normalize/common.js';

export interface SodaOptions {
  domain: string;
  datasetId: string;
  appToken?: string;
  watermark?: string;
  /** `:id` of the last row already processed at `watermark` (resumes inside a same-timestamp group). */
  watermarkId?: string;
  where?: string;
  pageSize?: number;
  /** Override the watermark column (business-date strategy). */
  watermarkField?: string;
}

export interface SodaPage {
  rows: Row[];
  /** Position of the last row in this page; persist it only after the page has been written. */
  cursor: { watermark: string; id: string };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;

export function buildSodaUrl(o: SodaOptions): string {
  const field = o.watermarkField ?? ':updated_at';
  const clauses: string[] = [];
  if (o.watermark) {
    const w = quote(o.watermark);
    clauses.push(
      o.watermarkId ? `(${field} > ${w} OR (${field} = ${w} AND :id > ${quote(o.watermarkId)}))` : `${field} > ${w}`,
    );
  }
  if (o.where) clauses.push(`(${o.where})`);
  const params = new URLSearchParams({
    $select: ':*, *',
    $order: `${field}, :id`,
    $limit: String(o.pageSize ?? 50_000),
  });
  if (clauses.length) params.set('$where', clauses.join(' AND '));
  return `https://${o.domain}/resource/${o.datasetId}.json?${params.toString()}`;
}

async function fetchJson(url: string, appToken?: string, attempt = 0): Promise<Row[]> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', ...(appToken ? { 'X-App-Token': appToken } : {}) },
    signal: AbortSignal.timeout(120_000),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 5) {
    await sleep(2 ** attempt * 2000);
    return fetchJson(url, appToken, attempt + 1);
  }
  if (!res.ok) throw new Error(`SODA ${res.status} for ${url}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as Row[];
}

export async function* sodaPages(o: SodaOptions): AsyncGenerator<SodaPage> {
  const field = o.watermarkField ?? ':updated_at';
  const pageSize = o.pageSize ?? 50_000;
  let after = { watermark: o.watermark, watermarkId: o.watermarkId };
  for (;;) {
    const rows = await fetchJson(buildSodaUrl({ ...o, ...after }), o.appToken);
    if (rows.length === 0) return;
    const last = rows[rows.length - 1];
    const watermark = last[field];
    const id = last[':id'];
    if (typeof watermark !== 'string' || typeof id !== 'string') {
      throw new Error(`SODA row is missing ${field} or :id; cannot advance the delta cursor`);
    }
    yield { rows, cursor: { watermark, id } };
    if (rows.length < pageSize) return;
    after = { watermark, watermarkId: id };
  }
}
