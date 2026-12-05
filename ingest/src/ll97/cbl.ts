/**
 * LL97 Covered Buildings List (DOB "Sustainability CBL", annual XLSX on nyc.gov — not on Socrata).
 * Discovers the newest `/assets/buildings/excel/cbl*.xlsx` link on DOB's LL97 page, streams the ~1M-row workbook
 * and keeps BBLs with "On LL97 CBL (Y/N)" = Y plus their compliance pathway (0–4).
 * nyc.gov answers 403 to non-browser user agents, so requests send a browser UA.
 */
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import ExcelJS from 'exceljs';

export const LL97_PAGE = 'https://www.nyc.gov/site/buildings/codes/ll97-greenhouse-gas-emissions-reductions.page';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export interface CblEntry {
  bbl: string;
  pathway?: number;
}

/** Newest CBL workbook link on the LL97 page (`cbl26.xlsx` beats `cbl_cy25.xlsx`). */
export function pickLatestCblUrl(html: string, base = 'https://www.nyc.gov'): string | undefined {
  const links = [...html.matchAll(/href="([^"]*\/excel\/cbl[^"]*\.xlsx)"/gi)].map((m) => m[1]);
  const year = (u: string) => Number(/cbl\D*(\d{2,4})\.xlsx/i.exec(u)?.[1] ?? 0) % 100;
  const best = [...new Set(links)].sort((a, b) => year(b) - year(a))[0];
  return best ? new URL(best, base).toString() : undefined;
}

export async function discoverCblUrl(fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await fetchImpl(LL97_PAGE, { headers: { 'user-agent': BROWSER_UA }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`LL97 page HTTP ${res.status}`);
  const url = pickLatestCblUrl(await res.text());
  if (!url) throw new Error('No Covered Buildings List link found on the LL97 page');
  return url;
}

const cell = (v: unknown): string => {
  if (v && typeof v === 'object') {
    const o = v as { text?: unknown; result?: unknown; richText?: Array<{ text: string }> };
    if (o.richText) return o.richText.map((r) => r.text).join('').trim();
    return String(o.text ?? o.result ?? '').trim();
  }
  return String(v ?? '').trim();
};

/** Column positions from the header row (headers carry stray spaces and drift between years). */
export function cblColumns(header: unknown[]): { bbl: number; ll97: number; pathway: number } | undefined {
  const h = Array.from(header, (x) => cell(x).toLowerCase().replace(/\s+/g, ' ')); // row.values is sparse (1-based)
  const bbl = h.findIndex((x) => x === 'bbl');
  const ll97 = h.findIndex((x) => x.startsWith('on ll97'));
  const pathway = h.findIndex((x) => x.includes('ll97 compliance pathway'));
  return bbl >= 0 && ll97 >= 0 ? { bbl, ll97, pathway } : undefined;
}

/** Streams the workbook; returns one entry per covered BBL. */
export async function parseCbl(input: Readable): Promise<CblEntry[]> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(input, { sharedStrings: 'cache', hyperlinks: 'ignore', styles: 'ignore', worksheets: 'emit' });
  const covered = new Map<string, CblEntry>();
  for await (const sheet of reader) {
    let cols: ReturnType<typeof cblColumns>;
    let headerSeen = false;
    for await (const row of sheet) {
      const values = (row.values as unknown[]) ?? [];
      if (!headerSeen) {
        headerSeen = true;
        cols = cblColumns(values);
        if (!cols) break; // not the data sheet (e.g. Data_Dictionary)
        continue;
      }
      if (!cols || cell(values[cols.ll97]).toUpperCase() !== 'Y') continue;
      const bbl = cell(values[cols.bbl]).replace(/\D/g, '');
      if (!/^[1-5]\d{9}$/.test(bbl)) continue;
      const p = cols.pathway >= 0 ? Number(cell(values[cols.pathway])) : NaN;
      covered.set(bbl, { bbl, pathway: Number.isInteger(p) ? p : covered.get(bbl)?.pathway });
    }
    if (covered.size) break; // data sheet done
  }
  return [...covered.values()];
}

export async function downloadCbl(url: string, fetchImpl: typeof fetch = fetch): Promise<Readable> {
  const res = await fetchImpl(url, { headers: { 'user-agent': BROWSER_UA }, signal: AbortSignal.timeout(300_000) });
  if (!res.ok || !res.body) throw new Error(`CBL download HTTP ${res.status}`);
  return Readable.fromWeb(res.body as unknown as WebReadableStream<Uint8Array>);
}
