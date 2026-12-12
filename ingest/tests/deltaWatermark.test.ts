import { afterEach, describe, expect, it, vi } from 'vitest';
import { deltaDataset } from '../src/jobs/delta.js';
import type { DatasetDef } from '../src/registry/datasets.js';
import type { IngestServices } from '../src/services/registry.js';

type SourceRow = { ':id': string; ':updated_at': string };

/** Minimal SODA server: honours the `(:updated_at, :id)` cursor, `$order=:updated_at, :id`, `$limit`, `$offset`. */
function stubSoda(rows: SourceRow[], beforeResponse: (requestNumber: number) => void = () => {}) {
  let requests = 0;
  vi.stubGlobal('fetch', async (input: string) => {
    beforeResponse(++requests);
    const url = new URL(input);
    const where = url.searchParams.get('$where') ?? '';
    const after = where.match(/:updated_at > '([^']+)'/)?.[1];
    const afterId = where.match(/:id > '([^']+)'/)?.[1];
    const offset = Number(url.searchParams.get('$offset') ?? 0);
    const limit = Number(url.searchParams.get('$limit'));
    const page = rows
      .filter(
        (r) =>
          !after ||
          r[':updated_at'] > after ||
          (afterId !== undefined && r[':updated_at'] === after && r[':id'] > afterId),
      )
      .sort((a, b) => a[':updated_at'].localeCompare(b[':updated_at']) || a[':id'].localeCompare(b[':id']))
      .slice(offset, offset + limit);
    return new Response(JSON.stringify(page), { status: 200 });
  });
}

function harness(initialWatermark: string) {
  const delivered = new Set<string>();
  const state: Record<string, unknown> = { _id: 'test-ds', watermark: initialWatermark };
  const ds = {
    id: 'test-ds',
    name: 'synthetic',
    collection: 'violations',
    strategy: 'system-watermark',
    schedule: 'delta',
    order: 0,
    normalize: (row: SourceRow) => {
      delivered.add(row[':id']);
      return [];
    },
  } as unknown as DatasetDef;
  const log = { child: () => log, info: () => {}, warn: () => {}, debug: () => {}, error: () => {} };
  const db = {
    collection: () => ({
      findOne: async () => ({ ...state }),
      updateOne: async (_filter: unknown, update: { $set?: Record<string, unknown> }) => {
        Object.assign(state, update.$set ?? {});
      },
    }),
  };
  const s = { db, log, config: { socrataDomain: 'example.test', batchSize: 1000 } } as unknown as IngestServices;
  return { s, ds, delivered, state };
}

const id = (i: number) => `row-${String(i).padStart(6, '0')}`;

afterEach(() => vi.unstubAllGlobals());

describe('deltaDataset watermark', () => {
  it('delivers every row of a same-:updated_at group when a run stops after the first page', async () => {
    // Live NYC data has groups like this, e.g. eabe-havv had 3,165,002 rows at one :updated_at on 2026-12-11.
    const T = '2026-12-11T17:41:54.923Z';
    const rows = Array.from({ length: 120_000 }, (_, i) => ({ ':id': id(i), ':updated_at': T }));
    stubSoda(rows);
    const { s, ds, delivered, state } = harness('2026-12-10T00:00:00.000Z');

    await deltaDataset(s, ds, Date.now() - 1); // time budget already spent: stops after page 1
    expect(state.watermark).toBe(T);
    await deltaDataset(s, ds, Date.now() + 60_000); // next scheduled run

    expect(delivered.size).toBe(120_000);
  });

  it('does not skip rows when the source changes between offset pages', async () => {
    const base = Date.parse('2026-12-11T00:00:00.000Z');
    const rows = Array.from({ length: 100_000 }, (_, i) => ({
      ':id': id(i),
      ':updated_at': new Date(base + i).toISOString(),
    }));
    // Publisher updates row-000000 (already returned on page 1) before page 2 is requested.
    stubSoda(rows, (n) => {
      if (n === 2) rows[0][':updated_at'] = '2026-12-11T12:00:00.000Z';
    });
    const { s, ds, delivered } = harness('2026-12-10T00:00:00.000Z');

    await deltaDataset(s, ds, Date.now() + 60_000);
    await deltaDataset(s, ds, Date.now() + 60_000);

    expect([...rows.map((r) => r[':id'])].filter((r) => !delivered.has(r))).toEqual([]);
  });
});
