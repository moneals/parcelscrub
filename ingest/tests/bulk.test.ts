import { describe, expect, it } from 'vitest';
import type { BlobServiceClient } from '@azure/storage-blob';
import { openBulkCsv } from '../src/socrata/bulk.js';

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
});
