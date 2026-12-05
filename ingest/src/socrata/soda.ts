/**
 * SODA incremental pulls (deltas): `$where=:updated_at > '{watermark}'`, ordered by `:updated_at, :id`,
 * paged with `$limit/$offset` (50k). Sends X-App-Token when configured; retries 429/5xx with backoff.
 */
import type { Row } from '../normalize/common.js';

export interface SodaOptions {
  domain: string;
  datasetId: string;
  appToken?: string;
  watermark?: string;
  where?: string;
  pageSize?: number;
  /** Override the watermark column (business-date strategy). */
  watermarkField?: string;
}

export interface SodaPage {
  rows: Row[];
  /** Max `:updated_at` (or watermark field) seen in this page. */
  maxWatermark?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function buildSodaUrl(o: SodaOptions, offset: number): string {
  const field = o.watermarkField ?? ':updated_at';
  const clauses: string[] = [];
  if (o.watermark) clauses.push(`${field} > '${o.watermark.replace(/'/g, "''")}'`);
  if (o.where) clauses.push(`(${o.where})`);
  const params = new URLSearchParams({
    $select: ':*, *',
    $order: `${field}, :id`,
    $limit: String(o.pageSize ?? 50_000),
    $offset: String(offset),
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
  for (let offset = 0; ; offset += pageSize) {
    const rows = await fetchJson(buildSodaUrl(o, offset), o.appToken);
    if (rows.length === 0) return;
    let max: string | undefined;
    for (const r of rows) {
      const v = r[field];
      if (typeof v === 'string' && (!max || v > max)) max = v;
    }
    yield { rows, maxWatermark: max };
    if (rows.length < pageSize) return;
  }
}
