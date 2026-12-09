import { describe, expect, it } from 'vitest';
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { BatchLoader } from '../src/jobs/load.js';
import type { DatasetDef } from '../src/registry/datasets.js';
import type { Normalizer } from '../src/normalize/common.js';

type Doc = Record<string, unknown> & { _id: string };

/** Minimal in-memory stand-in for the few Db calls BatchLoader makes. */
function fakeDb() {
  const cols = new Map<string, Map<string, Doc>>();
  const col = (name: string) => {
    if (!cols.has(name)) cols.set(name, new Map());
    const docs = cols.get(name)!;
    return {
      find: (q: Record<string, { $in: string[] }>) => {
        const [field, { $in }] = Object.entries(q)[0];
        return { toArray: async () => [...docs.values()].filter((d) => $in.includes(String(d[field]))) };
      },
      bulkWrite: async (ops: Array<{ updateOne: { filter: { _id: string }; update: Record<string, Record<string, unknown>>; upsert?: boolean } }>) => {
        let upserted = 0;
        for (const { updateOne: u } of ops) {
          let d = docs.get(u.filter._id);
          if (!d) {
            if (!u.upsert) continue;
            d = { _id: u.filter._id };
            docs.set(d._id, d);
            upserted++;
          }
          for (const [k, v] of Object.entries(u.update.$set ?? {})) {
            const [head, sub] = k.split(/\.(.+)/);
            if (sub) d[head] = { ...(d[head] as object), [sub]: v };
            else d[k] = v;
          }
        }
        return { upsertedCount: upserted, modifiedCount: ops.length - upserted, insertedCount: 0 };
      },
    };
  };
  return { db: { collection: col } as unknown as Db, dirty: () => [...(cols.get('dirty_bins')?.keys() ?? [])] };
}

const normalize: Normalizer = (row) => [
  {
    collection: 'violations',
    op: { updateOne: { filter: { _id: `v:${row.id}` }, update: { $set: { bin: row.bin, status: row.status, updatedAt: new Date().toISOString() } }, upsert: true } },
    dirtyBins: [String(row.bin)],
  },
];
const ds = { id: 'test-ds', normalize } as unknown as DatasetDef;
const log = { debug: () => undefined } as unknown as Logger;

async function load(db: Db, rows: Array<Record<string, string>>) {
  const loader = new BatchLoader(db, ds, 1000, log);
  for (const r of rows) await loader.add(r);
  return loader.flush();
}

describe('BatchLoader change detection', () => {
  it('only rewrites and marks dirty the records whose content changed', async () => {
    const { db, dirty } = fakeDb();
    const first = await load(db, [
      { id: '1', bin: '1000001', status: 'Open' },
      { id: '2', bin: '1000002', status: 'Open' },
    ]);
    expect(first).toMatchObject({ opsWritten: 2, dirtyBins: 2, unchanged: 0 });

    const before = dirty().length;
    const second = await load(db, [
      { id: '1', bin: '1000001', status: 'Open' }, // identical (only updatedAt differs)
      { id: '2', bin: '1000002', status: 'Closed' }, // changed
    ]);
    expect(second).toMatchObject({ opsWritten: 1, dirtyBins: 1, unchanged: 1 });
    expect(dirty()).toHaveLength(before);
  });

  it('pauses after each bulk write when a write pause is configured', async () => {
    const { db } = fakeDb();
    const pauses: number[] = [];
    const loader = new BatchLoader(db, ds, 2, log, 250, async (ms) => void pauses.push(ms));
    for (const id of ['1', '2', '3']) await loader.add({ id, bin: `100000${id}`, status: 'Open' });
    await loader.flush();
    expect(pauses).toEqual([250, 250]);
  });

  it('resolves freshly loaded lot-level complaints by _id, in small bulkWrites', async () => {
    const lots = Array.from({ length: 120 }, (_, i) => `1${String(i).padStart(9, '0')}`);
    const complaintWrites: Array<Array<{ updateMany?: { filter: Record<string, unknown> } }>> = [];
    const db = {
      collection: (name: string) => ({
        find: (q: Record<string, { $in: string[] }>) => {
          const docs = name === 'buildings' ? q.bbl.$in.map((bbl) => ({ _id: `b${bbl}`, bbl })) : [];
          return { toArray: async () => docs, [Symbol.asyncIterator]: async function* () { yield* docs; } };
        },
        bulkWrite: async (ops: Array<{ updateMany?: { filter: Record<string, unknown> } }>) => {
          if (name === 'complaints') complaintWrites.push(ops);
          return { upsertedCount: ops.length, modifiedCount: 0, insertedCount: 0 };
        },
      }),
    } as unknown as Db;
    const lotDs = {
      id: 'lot-ds',
      normalize: (row: Record<string, string>) => [
        {
          collection: 'complaints',
          op: { updateOne: { filter: { _id: `c:${row.id}` }, update: { $set: { bbl: row.bbl } }, upsert: true } },
          dirtyBins: [],
          dirtyBbls: [row.bbl],
        },
      ],
    } as unknown as DatasetDef;
    const loader = new BatchLoader(db, lotDs, 1000, log);
    for (const [i, bbl] of lots.entries()) await loader.add({ id: String(i), bbl });
    await loader.flush();
    const resolves = complaintWrites.slice(1);
    expect(resolves.map((ops) => ops.length)).toEqual([50, 50, 20]);
    expect(resolves[0][0].updateMany?.filter).toMatchObject({ _id: { $in: ['c:0'] }, bbl: lots[0] });
  });
});
