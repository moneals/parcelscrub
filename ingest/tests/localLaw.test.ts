import { describe, expect, it } from 'vitest';
import { computeLocalLaws, isLl152Exempt, ll152NextDue } from '../../shared/domain/localLaw.js';
import { estimateLl97ExcessTons } from '../src/summaries/compute.js';
import { cblColumns, pickLatestCblUrl } from '../src/ll97/cbl.js';
import type { LlFiling } from '../../shared/types/entities.js';

const dec2026 = new Date('2026-12-05T00:00:00Z');

describe('LL152', () => {
  it('rolls a passed sub-cycle forward four years instead of reporting it overdue', () => {
    expect(ll152NextDue('101', dec2026)).toEqual({ dueDate: '2028-12-31', subCycle: 'A' }); // CD 1: 2024 → 2028
    expect(ll152NextDue('308', dec2026)).toEqual({ dueDate: '2026-12-31', subCycle: 'C' }); // CD 8: due this year
    expect(ll152NextDue('214', dec2026)).toEqual({ dueDate: '2027-12-31', subCycle: 'D' });
  });

  it('never marks a building overdue and exempts 1–2 family / R-3 classes', () => {
    const r = computeLocalLaws({ block: '835', floors: 3, bldgClass: 'C1', cd: '101', filings: [], ll97Covered: false, today: dec2026 });
    expect(r.ll152.state).toBe('ok');
    expect(r.ll152.label).toBe('LL152 — Next inspection due by 2028-12-31 (sub-cycle A, CD 1)');
    expect(['A1', 'B2', 'S1', 'V0', 'CM'].every(isLl152Exempt)).toBe(true);
    expect(['C1', 'D4', 'O4', 'R4', 'S9'].some(isLl152Exempt)).toBe(false);
  });
});

describe('LL97', () => {
  const ll84 = (ghgTons: number, grossFloorArea: number) => [{ law: 'll84', cycle: '2024', metrics: { ghgTons, grossFloorArea } }] as unknown as LlFiling[];

  it('uses the statutory 2024–2029 office limit (0.00846 t/sf)', () => {
    expect(estimateLl97ExcessTons(ll84(10_000, 1_000_000), 'O4')).toBeCloseTo(10_000 - 8_460);
  });

  it('gives no estimate for unmapped classes or pathways not under Article 320 today', () => {
    expect(estimateLl97ExcessTons(ll84(10_000, 1_000_000), 'Z9')).toBeUndefined();
    expect(estimateLl97ExcessTons(ll84(10_000, 1_000_000), 'O4', 3)).toBeUndefined();
  });

  it('labels covered buildings by pathway without claiming they are within limits', () => {
    const r = computeLocalLaws({ block: '1', bldgClass: 'C1', filings: [], ll97Covered: true, ll97Pathway: 3, today: dec2026 });
    expect(r.ll97.label).toBe('LL97 — Covered (Article 321 — prescriptive energy measures)');
  });
});

describe('LL97 Covered Buildings List', () => {
  it('picks the newest workbook link on the DOB page', () => {
    const html = '<a href="/assets/buildings/excel/cbl_cy25.xlsx">2025</a> <a href="/assets/buildings/excel/cbl26.xlsx">2026</a>';
    expect(pickLatestCblUrl(html)).toBe('https://www.nyc.gov/assets/buildings/excel/cbl26.xlsx');
  });

  it('finds columns despite stray spaces in the headers (row.values is 1-based and sparse)', () => {
    // eslint-disable-next-line no-sparse-arrays
    const header = [, 'BBL', 'BIN', 'On LL97 CBL (Y/N)', ' LL97 Compliance Pathway', 'On LL84 CBL (Y/N)'];
    expect(cblColumns(header)).toEqual({ bbl: 1, ll97: 3, pathway: 4 });
  });
});
