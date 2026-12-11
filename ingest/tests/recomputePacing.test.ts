import { describe, expect, it } from 'vitest';
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { pickByRecordWeight, recomputeDirty } from '../src/summaries/recompute.js';

const log = { info: () => undefined, warn: () => undefined } as unknown as Logger;

/** dirty_bins yields one batch then empties; every other collection is empty. */
function fakeDb(dirtyBins: string[]) {
  let remaining = dirtyBins.map((_id) => ({ _id }));
  const empty = { toArray: async () => [], project: () => empty, limit: () => empty, sort: () => empty };
  return {
    collection: (name: string) => ({
      find: () =>
        name === 'dirty_bins'
          ? { limit: (n: number) => ({ toArray: async () => remaining.slice(0, n) }) }
          : empty,
      deleteMany: async (q: { _id: { $in: string[] } }) => {
        remaining = remaining.filter((d) => !q._id.$in.includes(d._id));
      },
      aggregate: () => empty,
      bulkWrite: async () => ({}),
    }),
  } as unknown as Db;
}

describe('recomputeDirty pacing', () => {
  it('pauses after each batch in proportion to its duration', async () => {
    const pauses: number[] = [];
    await recomputeDirty(fakeDb(['1000001', '1000002', '1000003']), 2, log, {
      pauseRatio: 1,
      sleep: async (ms) => void pauses.push(ms),
    });
    expect(pauses).toHaveLength(2);
    expect(pauses.every((ms) => ms >= 0 && ms <= 30_000)).toBe(true);
  });

  it('does not pause when the ratio is 0', async () => {
    const pauses: number[] = [];
    await recomputeDirty(fakeDb(['1000001', '1000002']), 1, log, { pauseRatio: 0, sleep: async (ms) => void pauses.push(ms) });
    expect(pauses).toHaveLength(0);
  });
});

describe('record-weighted batches', () => {
  const summaries = (weights: Record<string, number>) =>
    ({
      collection: () => ({
        find: (q: { _id: { $in: string[] } }) => ({
          toArray: async () => q._id.$in.filter((id) => id in weights).map((_id) => ({ _id, recordCount: weights[_id] })),
        }),
      }),
    }) as unknown as Db;

  it('stops before the record cap and isolates a building that exceeds it', async () => {
    const db = summaries({ a: 1000, b: 3000, c: 19000, d: 10 });
    expect(await pickByRecordWeight(db, ['a', 'b', 'c', 'd'], 5000)).toEqual({ bins: ['a', 'b'], records: 4000 });
    expect(await pickByRecordWeight(db, ['c', 'd'], 5000)).toEqual({ bins: ['c'], records: 19000 });
  });

  it('assumes a default weight for buildings without a summary', async () => {
    expect(await pickByRecordWeight(summaries({}), ['x', 'y', 'z'], 250)).toEqual({ bins: ['x', 'y'], records: 200 });
  });
});
