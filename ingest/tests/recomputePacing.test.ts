import { describe, expect, it } from 'vitest';
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { recomputeDirty } from '../src/summaries/recompute.js';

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
