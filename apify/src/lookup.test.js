import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, lookup } from './lookup.js';

const building = { bin: '1002677', bbl: '1002010001', bblDisplay: '1-00201-0001', addressLine: '245 Canal Street', cityLine: 'New York NY 10013', borough: 'Manhattan', canonicalPath: '/building/1002677/245-canal-street-manhattan', co: { exists: true } };
const summary = { scorecard: { dobOpen: 2, ecbUnresolved: 5, ecbUnpaidUsd: 3800, permitsOpen: 1, hpdOpen: 0 }, swo: { active: true }, vacate: { active: false }, titleAlert: { level: 'severe', headline: 'Active stop work order', reasons: [] }, localLaws: [], asOf: '2026-12-05T00:00:00Z' };

function fakeFetch(routes, calls = []) {
  return async (url) => {
    const u = new URL(url);
    calls.push(`${u.pathname}${u.search}`);
    const hit = Object.entries(routes).find(([p]) => u.pathname.endsWith(p));
    const body = typeof hit?.[1] === 'function' ? hit[1](u) : hit?.[1];
    return body instanceof Response ? body : new Response(JSON.stringify(body ?? {}), { status: hit ? 200 : 404 });
  };
}

test('resolves an address through search and flattens the building', async () => {
  const calls = [];
  const client = createClient({
    apiKey: 'k',
    fetchImpl: fakeFetch({ '/search': { data: [{ type: 'building', bin: '1002677' }] }, '/buildings/1002677': { data: { building, summary } } }, calls),
  });
  const item = await lookup(client, '245 Canal St', { includeViolations: false, includePermits: false, maxRecordsPerList: 10 });
  assert.equal(item.bin, '1002677');
  assert.equal(item.ecbUnpaidUsd, 3800);
  assert.equal(item.stopWorkOrder, true);
  assert.equal(item.url, 'https://www.parcelscrub.com/building/1002677/245-canal-street-manhattan');
  assert.match(calls[0], /\/search\?q=245\+Canal\+St/);
});

test('pages violations, keeps only open ones when asked, and retries a 503', async () => {
  let first = true;
  const client = createClient({
    apiKey: 'k',
    sleep: async () => undefined,
    fetchImpl: fakeFetch({
      '/buildings/1002677/violations': (u) =>
        u.searchParams.get('cursor')
          ? { data: [{ sourceId: 'c', status: 'Active' }], next: null }
          : { data: [{ sourceId: 'a', status: 'Resolved' }, { sourceId: 'b', status: 'Open' }], next: 'p2' },
      '/buildings/1002677': () => {
        if (first) {
          first = false;
          return new Response('{}', { status: 503, headers: { 'retry-after': '1' } });
        }
        return { data: { building, summary } };
      },
    }),
  });
  const item = await lookup(client, '1002677', { includeViolations: true, openOnly: true, includePermits: false, maxRecordsPerList: 10 });
  assert.deepEqual(item.violations.map((v) => v.sourceId), ['b', 'c']);
});

test('reports queries that match no building', async () => {
  const client = createClient({ apiKey: 'k', fetchImpl: fakeFetch({ '/search': { data: [] } }) });
  const item = await lookup(client, 'nowhere', { includeViolations: false, includePermits: false, maxRecordsPerList: 10 });
  assert.equal(item.error, 'No NYC building matched this query.');
});
