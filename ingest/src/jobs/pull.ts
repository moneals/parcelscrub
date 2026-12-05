/**
 * `pull <datasetId> [--where <soql>] [--limit N]` — small, bounded SODA pull for local development and spot
 * checks (e.g. load one building's records without a multi-GB bulk backfill). Upserts through the normal
 * normalizer + BatchLoader path and marks BINs dirty; does NOT move the dataset watermark.
 */
import type { IngestServices } from '../services/registry.js';
import { getDataset } from '../registry/datasets.js';
import { buildSodaUrl } from '../socrata/soda.js';
import type { Row } from '../normalize/common.js';
import { BatchLoader } from './load.js';

export interface PullOptions {
  where?: string;
  limit: number;
}

export function parsePullArgs(args: string[]): { datasetId: string; opts: PullOptions } {
  const [datasetId, ...rest] = args;
  if (!datasetId) throw new Error('pull requires <datasetId> [--where <soql>] [--limit N]');
  const opts: PullOptions = { limit: 1000 };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--where') opts.where = rest[++i];
    else if (rest[i] === '--limit') opts.limit = Number(rest[++i]);
    else throw new Error(`unknown pull option '${rest[i]}'`);
  }
  if (!Number.isInteger(opts.limit) || opts.limit < 1 || opts.limit > 50_000) throw new Error('--limit must be 1..50000');
  return { datasetId, opts };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runPull(s: IngestServices, datasetId: string, opts: PullOptions): Promise<number> {
  const ds = getDataset(datasetId);
  const log = s.log.child({ job: 'pull', dataset: ds.id });
  const where = [ds.where, opts.where].filter(Boolean).map((w) => `(${w})`).join(' AND ') || undefined;
  const url = buildSodaUrl({ domain: s.config.socrataDomain, datasetId: ds.id, where, pageSize: opts.limit }, 0);
  let rows: Row[] | undefined;
  for (let attempt = 0; attempt < 6 && !rows; attempt++) {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', ...(s.config.socrataAppToken ? { 'X-App-Token': s.config.socrataAppToken } : {}) },
      signal: AbortSignal.timeout(120_000),
    });
    if (res.ok) rows = (await res.json()) as Row[];
    else if (res.status === 429 || res.status >= 500) await sleep(2 ** attempt * 2000);
    else throw new Error(`SODA ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  if (!rows) throw new Error(`SODA unavailable for ${ds.id} after retries`);
  const loader = new BatchLoader(s.db, ds, s.config.batchSize, log);
  for (const row of rows) await loader.add(row);
  const stats = await loader.flush();
  log.info({ ...stats, where }, 'pull complete');
  return rows.length;
}
