/**
 * Official short labels for violation codes, taken from the agencies' own Socrata datasets with one grouped query
 * each (no re-ingest): ECB `infraction_code1` → `section_law_description1` (6bgk-3dad) and DOB legacy
 * `violation_type_code` → `violation_type` (3h2n-5cm9).
 */
import type { ViolationSource } from '../../../shared/types/entities.js';

export type CodeLabels = Map<string, string>; // key = `${source}|${CODE}`

export const labelKey = (source: ViolationSource, code: string) => `${source}|${code.trim().toUpperCase()}`;

/** "28-301.1      FAILURE TO MAINTAIN BUILDING …" → "Failure to maintain building … (§ 28-301.1)". */
export function ecbLabel(raw: string): string | undefined {
  const m = /^\s*(\S+)\s{2,}(.+?)\s*$/.exec(raw) ?? /^\s*([\dA-Z][\d.\-A-Z()]*)\s+(.+?)\s*$/.exec(raw);
  const section = m?.[1];
  const text = (m?.[2] ?? raw).replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  const sentence = text.charAt(0) + text.slice(1).toLowerCase();
  return section && /\d/.test(section) ? `${sentence} (§ ${section})` : sentence;
}

/** "LL1081-LOCAL LAW 10/81 - ELEVATOR      ELEVATOROPTIONAL" → "Local law 10/81 - elevator". */
export function dobLabel(code: string, raw: string): string | undefined {
  const first = raw.split(/\s{2,}/)[0]?.trim() ?? '';
  const text = first.toUpperCase().startsWith(`${code.toUpperCase()}-`) ? first.slice(code.length + 1) : first;
  if (!text) return undefined;
  return text.charAt(0) + text.slice(1).toLowerCase();
}

async function soda<T>(domain: string, datasetId: string, query: string, appToken?: string): Promise<T[]> {
  const res = await fetch(`https://${domain}/resource/${datasetId}.json?${query}`, {
    headers: appToken ? { 'X-App-Token': appToken } : {},
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`SODA ${datasetId} HTTP ${res.status}`);
  return (await res.json()) as T[];
}

/** Most frequent label per code wins (a few codes carry slightly different wordings over time). */
export async function fetchCodeLabels(domain: string, appToken?: string): Promise<CodeLabels> {
  const labels: CodeLabels = new Map();
  const best = new Map<string, number>();
  const add = (key: string, label: string | undefined, n: number) => {
    if (!label || n <= (best.get(key) ?? -1)) return;
    best.set(key, n);
    labels.set(key, label);
  };
  const ecb = await soda<{ infraction_code1?: string; section_law_description1?: string; n: string }>(
    domain,
    '6bgk-3dad',
    '$select=infraction_code1,section_law_description1,count(*) as n&$group=infraction_code1,section_law_description1&$limit=50000',
    appToken,
  );
  for (const r of ecb) {
    if (r.infraction_code1 && r.section_law_description1) add(labelKey('ecb', r.infraction_code1), ecbLabel(r.section_law_description1), Number(r.n));
  }
  const dob = await soda<{ violation_type_code?: string; violation_type?: string; n: string }>(
    domain,
    '3h2n-5cm9',
    '$select=violation_type_code,violation_type,count(*) as n&$group=violation_type_code,violation_type&$limit=5000',
    appToken,
  );
  for (const r of dob) {
    if (r.violation_type_code && r.violation_type) add(labelKey('dob', r.violation_type_code), dobLabel(r.violation_type_code, r.violation_type), Number(r.n));
  }
  return labels;
}
