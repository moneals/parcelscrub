/**
 * parcelscrub API client for the Apify actor: resolve a free-text query to a building, then collect its summary
 * and (optionally) violations and permits, flattened into one dataset item per building.
 */
export const API_BASE = 'https://www.parcelscrub.com/api/v1';
export const SITE_BASE = 'https://www.parcelscrub.com';
const CLOSED = /resolv|closed|dismiss|rescind|paid|cured|certif|complied|satisfied|written off|vacated/i;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createClient({ apiKey, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), base = API_BASE }) {
  async function get(path, params = {}) {
    const url = new URL(`${base}${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(url, { headers: { 'X-API-Key': apiKey, Accept: 'application/json', 'User-Agent': 'parcelscrub-apify-actor/1.0' } });
      if (res.ok) return res.json();
      // 429 = per-minute throttle, 503 = brief database unavailability; both say when to come back.
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        const retryAfter = Number(res.headers.get('retry-after')) || 2 ** attempt * 5;
        await sleep(Math.min(retryAfter, 60) * 1000);
        continue;
      }
      let message = `HTTP ${res.status}`;
      try {
        message = (await res.json())?.error?.message ?? message;
      } catch {
        /* non-JSON body */
      }
      throw new ApiError(res.status, message);
    }
  }

  async function collect(path, params, max) {
    const out = [];
    let cursor;
    do {
      const page = await get(path, { ...params, limit: Math.min(500, max - out.length), cursor });
      out.push(...page.data);
      cursor = page.next ?? undefined;
    } while (cursor && out.length < max);
    return out.slice(0, max);
  }

  return { get, collect };
}

export async function resolveBin(client, query) {
  const q = String(query).trim();
  if (/^[1-5]\d{6}$/.test(q)) return q;
  const { data } = await client.get('/search', { q, limit: 5 });
  const hit = data.find((r) => r.bin) ?? null;
  return hit ? hit.bin : null;
}

export function toItem(query, building, summary, extras = {}) {
  const sc = summary.scorecard ?? {};
  return {
    query,
    bin: building.bin,
    bbl: building.bblDisplay ?? building.bbl,
    address: `${building.addressLine}, ${building.cityLine}`,
    borough: building.borough,
    yearBuilt: building.yearBuilt ?? null,
    floors: building.floors ?? null,
    residentialUnits: building.unitsRes ?? null,
    buildingClass: building.bldgClass ? `${building.bldgClass} ${building.bldgClassLabel ?? ''}`.trim() : null,
    landmark: building.individualLandmark || Boolean(building.historicDistrict),
    certificateOfOccupancy: building.co?.exists ?? false,
    titleAlert: summary.titleAlert?.headline ?? null,
    titleAlertLevel: summary.titleAlert?.level ?? null,
    titleAlertReasons: summary.titleAlert?.reasons ?? [],
    openDobViolations: sc.dobOpen ?? 0,
    unresolvedEcb: sc.ecbUnresolved ?? 0,
    ecbUnpaidUsd: sc.ecbUnpaidUsd ?? 0,
    openPermits: sc.permitsOpen ?? 0,
    openHpd: sc.hpdOpen ?? 0,
    hpdClassC: sc.hpdClassC ?? 0,
    complaints90d: sc.complaints90d ?? 0,
    stopWorkOrder: Boolean(summary.swo?.active),
    vacateOrder: Boolean(summary.vacate?.active),
    localLaws: summary.localLaws ?? [],
    dataAsOf: summary.asOf ?? null,
    url: `${SITE_BASE}${building.canonicalPath}`,
    ...extras,
  };
}

export async function lookup(client, query, opts) {
  const bin = await resolveBin(client, query);
  if (!bin) return { query, error: 'No NYC building matched this query.' };
  const { data } = await client.get(`/buildings/${bin}`);
  const extras = {};
  if (opts.includeViolations) {
    const all = await client.collect(`/buildings/${bin}/violations`, {}, opts.openOnly ? Math.max(opts.maxRecordsPerList * 5, 500) : opts.maxRecordsPerList);
    extras.violations = (opts.openOnly ? all.filter((v) => !CLOSED.test(v.status ?? '')) : all).slice(0, opts.maxRecordsPerList);
  }
  if (opts.includePermits) extras.permits = await client.collect(`/buildings/${bin}/permits`, {}, opts.maxRecordsPerList);
  return toItem(query, data.building, data.summary, extras);
}
