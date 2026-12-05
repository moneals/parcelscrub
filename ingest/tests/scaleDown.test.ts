import { describe, expect, it } from 'vitest';
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { runScaleDown, type ArmFetch, type ScaleDownSettings } from '../src/jobs/scaleDown.js';

const log = { info: () => undefined, warn: () => undefined } as unknown as Logger;
const settings: ScaleDownSettings = {
  clusterId: '/subscriptions/s/resourceGroups/rg/providers/Microsoft.DocumentDB/mongoClusters/c',
  jobIds: [
    '/subscriptions/s/resourceGroups/rg/providers/Microsoft.App/jobs/backfill',
    '/subscriptions/s/resourceGroups/rg/providers/Microsoft.App/jobs/delta',
  ],
  fromTier: 'M25',
  toTier: 'M20',
  maxDirty: 100,
  windowUtc: [9, 11],
};
const inWindow = new Date('2026-12-06T09:45:00Z');

function fakeArm(tier: string, statuses: Record<string, string[]>) {
  const patches: unknown[] = [];
  const arm: ArmFetch = async (method, path, body) => {
    if (method === 'PATCH') return void patches.push(body);
    const job = /jobs\/([^/]+)\/executions/.exec(path)?.[1];
    if (job) return { value: (statuses[job] ?? []).map((status) => ({ properties: { status } })) };
    return { location: 'eastus2', properties: { provisioningState: 'Succeeded', compute: { tier } } };
  };
  return { arm, patches };
}

const db = (dirty: number) =>
  ({ collection: () => ({ countDocuments: async (_q: unknown, o: { limit: number }) => Math.min(dirty, o.limit) }) }) as unknown as Db;

describe('runScaleDown', () => {
  it('scales down in the window once no ingest job is running and the dirty backlog has drained', async () => {
    const { arm, patches } = fakeArm('M25', { backfill: ['Succeeded', 'Failed'], delta: ['Succeeded'] });
    expect(await runScaleDown(db(5), log, settings, arm, inWindow)).toBe(true);
    expect(patches).toEqual([{ location: 'eastus2', properties: { compute: { tier: 'M20' } } }]);
  });

  it('waits while any watched job is running, the backlog is large, or outside the window', async () => {
    const running = fakeArm('M25', { delta: ['Running'] });
    expect(await runScaleDown(db(0), log, settings, running.arm, inWindow)).toBe(false);
    const backlog = fakeArm('M25', {});
    expect(await runScaleDown(db(500), log, settings, backlog.arm, inWindow)).toBe(false);
    const daytime = fakeArm('M25', {});
    expect(await runScaleDown(db(0), log, settings, daytime.arm, new Date('2026-12-06T15:15:00Z'))).toBe(false);
    expect([...running.patches, ...backlog.patches, ...daytime.patches]).toEqual([]);
  });

  it('never touches a cluster that is not on the temporary tier', async () => {
    const { arm, patches } = fakeArm('M30', {});
    expect(await runScaleDown(db(0), log, settings, arm, inWindow)).toBe(false);
    expect(patches).toEqual([]);
  });
});
