import { describe, expect, it } from 'vitest';
import type { BlobServiceClient } from '@azure/storage-blob';
import { openBulkCsv } from '../src/socrata/bulk.js';
import { querySignature, resumePoint, isSourceOutage } from '../src/jobs/backfill.js';
import type { DatasetDef } from '../src/registry/datasets.js';
import type { IngestState } from '../../shared/types/entities.js';

const blob = {
  getContainerClient: () => ({
    createIfNotExists: async () => undefined,
    getBlockBlobClient: () => ({ uploadData: async () => undefined }),
  }),
} as unknown as BlobServiceClient;

function csv(rows: Array<[string, string]>): string {
  return ['":id","bin"', ...rows.map(([id, bin]) => `"${id}","${bin}"`)].join('\n');
}

async function collect(it: AsyncIterable<Record<string, unknown>>) {
  const out = [];
  for await (const r of it) out.push(r);
  return out;
}

describe('openBulkCsv', () => {
  it('pages by :id and retries a page whose connection drops', async () => {
    const pages = [csv([['row-1', '1000001'], ['row-2', '1000002']]), csv([['row-3', '1000003']])];
    const urls: string[] = [];
    let failedOnce = false;
    const fetchImpl = (async (url: string) => {
      urls.push(decodeURIComponent(url.replace(/\+/g, ' ')));
      if (urls.length === 2 && !failedOnce) {
        failedOnce = true;
        throw new TypeError('terminated');
      }
      return new Response(pages.shift());
    }) as unknown as typeof fetch;

    const bulk = await openBulkCsv({ domain: 'd', datasetId: 'x', blob, pageSize: 2, fetchImpl, sleep: async () => undefined });
    const rows = await collect(bulk.rows);

    expect(rows).toEqual([{ bin: '1000001' }, { bin: '1000002' }, { bin: '1000003' }]);
    expect(await bulk.columns).toEqual(['bin']);
    expect(urls[1]).toContain(":id > 'row-2'");
    expect(urls[2]).toBe(urls[1]); // the retried page asks for the same keyset position
  });

  it('fails the dataset (not the process) once retries are exhausted', async () => {
    const fetchImpl = (async () => new Response('busy', { status: 503 })) as unknown as typeof fetch;
    const bulk = await openBulkCsv({ domain: 'd', datasetId: 'x', blob, retries: 2, fetchImpl, sleep: async () => undefined });
    await expect(collect(bulk.rows)).rejects.toThrow(/after 3 attempt\(s\): Error: HTTP 503/);
  });

  it('resumes after a saved cursor and reports the last row handed out', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(decodeURIComponent(url.replace(/\+/g, ' ')));
      return new Response(csv([['row-8', '1000008'], ['row-9', '1000009']]));
    }) as unknown as typeof fetch;
    const bulk = await openBulkCsv({ domain: 'd', datasetId: 'x', blob, pageSize: 5, startAfterId: 'row-7', fetchImpl });
    expect(bulk.cursor()).toBe('row-7');
    const it = bulk.rows[Symbol.asyncIterator]();
    await it.next();
    await it.next();
    // The consumer holds row-9 but may not have written it yet; the checkpoint stays on row-8.
    expect(bulk.cursor()).toBe('row-8');
    await it.next();
    expect(bulk.cursor()).toBe('row-9');
    expect(urls[0]).toContain(":id > 'row-7'");
  });
});

describe('resumePoint', () => {
  const ds = { id: 'x', bulkSelect: 'bin', where: undefined } as unknown as DatasetDef;
  const state = (backfill: IngestState['backfill']) => ({ _id: 'x', datasetId: 'x', strategy: 'system-watermark', backfill }) as IngestState;

  it('resumes an interrupted run of the same query and restarts otherwise', () => {
    const b = { status: 'failed' as const, cursor: 'row-7', rowsDone: 700, startedAt: '2026-12-05T17:46:00.000', signature: querySignature(ds) };
    expect(resumePoint(state(b), ds)).toEqual({ cursor: 'row-7', rowsDone: 700, startedAt: '2026-12-05T17:46:00.000' });
    expect(resumePoint(state({ ...b, status: 'done' }), ds).cursor).toBeNull();
    expect(resumePoint(state({ ...b, signature: '*|' }), ds).cursor).toBeNull();
    expect(resumePoint(null, ds).cursor).toBeNull();
  });
});

describe('isSourceOutage', () => {
  it('waits out NYC Open Data rate limits and server errors but not bad queries', () => {
    expect(isSourceOutage(new Error('Bulk page failed for 64uk-42ks after 6 attempt(s): Error: HTTP 503'))).toBe(true);
    expect(isSourceOutage(new Error('Bulk page failed for jz4z-kudi after 6 attempt(s): Error: HTTP 429'))).toBe(true);
    expect(isSourceOutage(new Error('Bulk page failed for x after 1 attempt(s): Error: HTTP 400'))).toBe(false);
  });
});
