import { describe, expect, it } from 'vitest';
import { oathHearings } from '../src/normalize/violations.js';
import { coDobNow } from '../src/normalize/reference.js';

describe('coDobNow', () => {
  it('reads the live DOB NOW CO row shape (two-digit-year issuance timestamp)', () => {
    const ops = coDobNow({ bin: '1001905', c_of_o_number: '1001905-0000002', c_of_o_issuance_date: '02/15/22 11:08:46 AM', c_of_o_filing_type: 'Renewal Without Change' });
    expect(ops.length).toBeGreaterThan(0);
    expect(JSON.stringify(ops)).toContain('2022-02-15');
  });
});

describe('oathHearings', () => {
  it('targets the unpadded ECB violation id for a zero-padded OATH ticket', () => {
    const [op] = oathHearings({ ticket_number: '034044233R', issuing_agency: 'DEPT. OF BUILDINGS', hearing_status: 'PAID IN FULL' });
    expect((op.op as { updateOne: { filter: unknown } }).updateOne.filter).toEqual({ _id: 'ecb:34044233R' });
  });
});
