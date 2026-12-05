#!/usr/bin/env node
/**
 * API smoke test — hits every route registered in api/src/functions and prints status + a short body excerpt.
 * Usage: node scripts/smoke-api.mjs [baseUrl] [bin] [violationId]
 *   baseUrl defaults to http://localhost:7071 (func start) — use http://localhost:4280 for `swa start`.
 * A route FAILS when its status is outside the expected set for that route (5xx is never expected,
 * except checkout/portal 503 when Stripe keys are placeholders).
 * Creates no data except what the endpoints themselves write (e.g. a watch preview row for the test email).
 */
const base = (process.argv[2] ?? 'http://localhost:7071').replace(/\/+$/, '');
const bin = process.argv[3] ?? '1000000';
const vio = process.argv[4] ?? 'ecb-00000000X';
const json = (b) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

/** [label, path, expected statuses, init?] */
const cases = [
  ['health', '/api/health', [200]],
  ['render building (direct)', `/api/render/building/${bin}/x`, [200, 301, 404]],
  ['render building HEAD', `/api/render/building/${bin}/x`, [200, 301, 404], { method: 'HEAD' }],
  ['render issue (direct)', `/api/render/issue/${vio}`, [200, 404]],
  ['render issue code', '/api/render/issue/code/251', [200, 404]],
  ['render issue local-law', '/api/render/issue/local-law/ll11', [200, 404]],
  ['sitemap index', '/api/sitemaps/index', [200, 404]],
  ['sitemap bad name', '/api/sitemaps/nope', [400, 404]],
  ['buildings/{bin}', `/api/buildings/${bin}`, [200, 404]],
  ['buildings/{bin} invalid', '/api/buildings/9999999', [400, 404, 422]],
  ['buildings/high-risk', '/api/buildings/high-risk', [200]],
  ['search', '/api/search?q=5%20avenue&limit=5', [200]],
  ['search too short', '/api/search?q=a', [400, 422]],
  ['issues/{id}', `/api/issues/${vio}`, [200, 404]],
  ['codes/{code} local law', '/api/codes/ll11', [200, 404]],
  ['codes/{code} violation', '/api/codes/251', [200, 404]],
  ['checkout (building)', '/api/checkout', [200, 404, 503], json({ kind: 'building', bin })],
  ['checkout invalid', '/api/checkout', [400, 422], json({ kind: 'building' })],
  ['stripe webhook no sig', '/api/stripe/webhook', [400, 401], json({})],
  ['stripe webhook bad sig', '/api/stripe/webhook', [400, 503], { ...json({}), headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=bad' } }],
  ['orders/{sessionId}', '/api/orders/cs_test_aaaaaaaaaaaaaaaa', [200, 404]],
  ['reports download bad token', '/api/reports/xxxxxxxxxxxxxxxxxxxxxxxx/pdf', [400, 401, 403, 404]],
  ['reports resend', '/api/reports/resend', [200, 202, 404], json({ email: 'smoke@example.com', orderId: 'ord_smoke' })],
  ['watch preview', '/api/watch/preview', [200, 201, 202, 404], json({ email: 'smoke@example.com', bin })],
  ['watch confirm bad token', '/api/watch/confirm/aaaaaaaaaaaaaaaaaaaa', [200, 302, 404, 410]],
  ['watch unsubscribe bad token', '/api/watch/unsubscribe/aaaaaaaaaaaaaaaaaaaa', [200, 302, 404, 410]],
  ['portal', '/api/portal', [200, 202, 404, 503], json({ email: 'smoke@example.com' })],
  ['v1 building (no key)', `/api/v1/buildings/${bin}`, [401]],
  ['v1 violations (no key)', `/api/v1/buildings/${bin}/violations`, [401]],
  ['v1 permits (no key)', `/api/v1/buildings/${bin}/permits`, [401]],
  ['v1 local-laws (no key)', `/api/v1/buildings/${bin}/local-laws`, [401]],
  ['v1 search (no key)', '/api/v1/search?q=5th', [401]],
  ['v1 issue (no key)', `/api/v1/issues/${vio}`, [401]],
  ['v1 usage (no key)', '/api/v1/usage', [401]],
  ['v1 bad key', `/api/v1/buildings/${bin}`, [401], { headers: { 'X-API-Key': 'ps_live_invalid' } }],
  ['v1 openapi', '/api/v1/openapi.json', [200]],
];

let failed = 0;
console.log(`base ${base}  bin ${bin}  violation ${vio}\n`);
for (const [label, path, expected, init] of cases) {
  let status = 0;
  let excerpt = '';
  try {
    const res = await fetch(base + path, { redirect: 'manual', ...init, signal: AbortSignal.timeout(30_000) });
    status = res.status;
    excerpt = (await res.text()).replace(/\s+/g, ' ').slice(0, 110);
  } catch (e) {
    excerpt = String(e);
  }
  const ok = expected.includes(status);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(status).padEnd(3)}  ${(init?.method ?? 'GET').padEnd(4)} ${path.padEnd(48)} ${label} | ${excerpt}`);
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
