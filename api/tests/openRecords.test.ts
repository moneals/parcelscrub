import { describe, expect, it } from 'vitest';
import type { Complaint, PermitJob, Violation } from '../../shared/types/entities.js';
import { dropBisMirrors } from '../../shared/domain/recordStatus.js';
import { getOpenRecords } from '../src/services/readModel.js';
import type { IDatabaseService } from '../src/services/interfaces/IDatabaseService.js';

describe('dropBisMirrors', () => {
  const v = (source: Violation['source'], sourceId: string, issueDate: string, code?: string) => ({ source, sourceId, issueDate, code });

  it('keeps one row for a safety violation DOB mirrored into BIS, and keeps DOB NOW-only ones', () => {
    const rows = [
      v('dob', '2622110', '2023-04-25', 'LBLVIO'),
      v('dobsafety', '042523LBLVIO09979', '2023-04-25', 'LBLVIO'),
      v('dob', '2286221', '2018-05-16', 'AEUHAZ1'),
      v('dobsafety', '051618AEUHAZ100205', '2018-05-16', 'FTC-AEU-HAZ'),
      v('dobsafety', 'VIO-FTC-AEU-HAZ-202609-0041306', '2026-09-30', 'FTC-AEU-HAZ'),
      v('dobsafety', '111425LBLVIO06771', '2025-11-14', 'LBLVIO'),
    ];
    expect(dropBisMirrors(rows).map((r) => r.sourceId)).toEqual([
      '2622110',
      '2286221',
      'VIO-FTC-AEU-HAZ-202609-0041306',
      '111425LBLVIO06771',
    ]);
  });
});

const violation = { _id: 'ecb:34044233R', source: 'ecb', sourceId: '34044233R', bin: '2098786', issueDate: '2026-04-14', description: 'FACADE', status: 'DEFAULT', balanceDueUsd: 6000 } as Violation;
const permit = (id: string, expiresAt?: string) =>
  ({ _id: `dobnow-permit:${id}`, source: 'dobnow-permit', bin: '2098786', status: 'Permit Issued', filedAt: '2024-08-16', expiresAt }) as PermitJob;

const db = {
  listOpenViolations: async () => ({ items: [violation], total: 12 }),
  listUnclosedPermits: async () => [permit('B00111111-I1', '2027-01-01'), permit('B00222222-I1', '2025-01-01')],
  listDobComplaintsSince: async () => ({ items: [] as Complaint[], total: 0 }),
} as unknown as IDatabaseService;

describe('getOpenRecords', () => {
  it('lists open items masked and without amounts, drops lapsed permits and keeps the full total', async () => {
    const open = await getOpenRecords(db, '2098786', new Date('2026-12-06T00:00:00Z'));
    expect(open.violations.total).toBe(12);
    expect(open.violations.items[0]).toMatchObject({ source: 'OATH/ECB', status: 'DEFAULT', amountUsd: null });
    expect(open.violations.items[0].record).not.toContain('34044233R');
    expect(open.permits.total).toBe(1);
    expect(open.complaints).toEqual({ items: [], total: 0 });
  });
});
