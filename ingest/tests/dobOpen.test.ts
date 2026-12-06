import { describe, expect, it } from 'vitest';
import type { BinSummary, Building, Violation } from '../../shared/types/entities.js';
import { computeSummary } from '../src/summaries/compute.js';
import { describeChanges } from '../src/watchdog/diff.js';

const building = { _id: '2098786', bin: '2098786', bbl: '2025090001', block: '2509', borough: 'Bronx', address: { houseNo: '1177', street: 'ANDERSON AVENUE', zip: '10452', norm: '1177 ANDERSON AVE' }, akas: [] } as unknown as Building;
const v = (source: Violation['source'], sourceId: string, issueDate: string, code: string, status = 'Active') =>
  ({ _id: `${source}:${sourceId}`, source, sourceId, bin: '2098786', issueDate, code, status, description: code }) as Violation;
const summarize = (violations: Violation[]) =>
  computeSummary({ building, violations, permits: [], complaints: [], filings: [], certificates: [], ll97Covered: false, today: new Date('2026-12-06') });

describe('open DOB violations (dobBasis 2)', () => {
  it('counts DOB NOW-only safety violations once and skips the ones DOB mirrors into BIS', () => {
    const s = summarize([
      v('dob', '2622110', '2023-04-25', 'LBLVIO'),
      v('dobsafety', '042523LBLVIO09979', '2023-04-25', 'LBLVIO'),
      v('dobsafety', 'VIO-FTC-AEU-HAZ-202609-0041306', '2026-09-30', 'FTC-AEU-HAZ'),
      v('dobsafety', '051816AEUHAZ100137', '2016-05-18', 'FTC-AEU-HAZ', 'Dismissed'),
    ]);
    expect(s.dob.open).toBe(2);
    expect(s.dobBasis).toBe(2);
  });

  it('does not alert Watchdog subscribers for a count that only changed by definition', () => {
    const after = summarize([v('dob', '2622110', '2023-04-25', 'LBLVIO'), v('dobsafety', 'VIO-A-1', '2026-09-30', 'X')]);
    const before: BinSummary = { ...after, dob: { open: 1 }, dobBasis: undefined, titleAlert: { ...after.titleAlert, level: 'watch' } };
    expect(describeChanges(before, after)).toEqual([]);
    expect(describeChanges({ ...before, dobBasis: 2 }, after)).toContain('Open DOB violations: 1 → 2');
  });
});
