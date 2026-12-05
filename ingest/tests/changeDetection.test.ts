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
});
