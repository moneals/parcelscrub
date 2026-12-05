import { describe, expect, it } from 'vitest';
import type { Logger } from 'pino';
import { CloudflarePurger, PURGE_EVERYTHING_THRESHOLD } from '../src/cdn/purge.js';

const log = { info: () => undefined, warn: () => undefined } as unknown as Logger;

function recorder() {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
  return { bodies, fetchImpl };
}

describe('CloudflarePurger', () => {
  it('purges by URL in batches of 30 for small change sets', async () => {
    const { bodies, fetchImpl } = recorder();
    const p = new CloudflarePurger('t', 'z', log, fetchImpl);
    const urls = Array.from({ length: 45 }, (_, i) => `https://www.parcelscrub.com/building/${1000000 + i}`);
    expect(await p.purgeUrls(urls)).toBe(45);
    expect(bodies.map((b) => (b.files as string[]).length)).toEqual([30, 15]);
  });

  it('switches to a single purge-everything once a run exceeds the threshold, then stops calling', async () => {
    const { bodies, fetchImpl } = recorder();
    const p = new CloudflarePurger('t', 'z', log, fetchImpl);
    const batch = (n: number, off: number) => Array.from({ length: n }, (_, i) => `u${off + i}`);
    await p.purgeUrls(batch(PURGE_EVERYTHING_THRESHOLD - 10, 0));
    const before = bodies.length;
    await p.purgeUrls(batch(20, 1e6));
    await p.purgeUrls(batch(500, 2e6));
    expect(bodies.slice(before)).toEqual([{ purge_everything: true }]);
  });
});
