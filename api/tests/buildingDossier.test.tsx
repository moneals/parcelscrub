import { describe, expect, it } from 'vitest';
import { isOpenPermit } from '../../shared/domain/recordStatus.js';
import { PDF_CLOSED_ROWS_PER_SECTION, pdfSection } from '../src/services/pdf/BuildingDossier.js';

describe('isOpenPermit', () => {
  const today = new Date('2026-12-04T00:00:00Z');

  it('treats Letter of Completion / Certificate of Operation as closed', () => {
    expect(isOpenPermit({ source: 'dobnow-job', status: 'LOC Issued' }, today)).toBe(false);
    expect(isOpenPermit({ source: 'dobnow-job', status: 'TA Certificate of Operation Issued' }, today)).toBe(false);
  });

  it('treats an issued permit past its expiration as not open', () => {
    expect(isOpenPermit({ source: 'bis-permit', status: 'ISSUED', expiresAt: '2009-05-01' }, today)).toBe(false);
    expect(isOpenPermit({ source: 'dobnow-permit', status: 'Permit Issued', expiresAt: '2027-03-01' }, today)).toBe(true);
  });

  it('keeps jobs open until signed off, regardless of age', () => {
    expect(isOpenPermit({ source: 'bis-job', status: 'PERMIT ISSUED - ENTIRE JOB/WORK' }, today)).toBe(true);
    expect(isOpenPermit({ source: 'bis-job', status: 'SIGNED OFF' }, today)).toBe(false);
  });
});

describe('pdfSection', () => {
  it('lists every open row and caps closed rows to the most recent ones', () => {
    const rows = [
      ...Array.from({ length: 3 }, (_, i) => ({ open: true, date: `2020-01-0${i + 1}` })),
      ...Array.from({ length: PDF_CLOSED_ROWS_PER_SECTION + 20 }, (_, i) => ({ open: false, date: `2010-01-01T00:00:${String(i).padStart(2, '0')}` })),
    ];
    const s = pdfSection(rows, (r) => r.open, (r) => r.date);
    expect(s.open).toBe(3);
    expect(s.closedTotal).toBe(PDF_CLOSED_ROWS_PER_SECTION + 20);
    expect(s.closedShown).toBe(PDF_CLOSED_ROWS_PER_SECTION);
    expect(s.rows).toHaveLength(3 + PDF_CLOSED_ROWS_PER_SECTION);
    expect(s.rows[0].date).toBe('2020-01-03');
    expect(s.rows[3].date).toBe(`2010-01-01T00:00:${PDF_CLOSED_ROWS_PER_SECTION + 19}`);
  });
});
