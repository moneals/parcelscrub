import type { Complaint, PermitJob, Violation } from '../types/entities.js';

/** Single source of truth for "is this record still open?" — used by the scorecard, the dossier PDF and the free lists. */

export const CLOSED_PERMIT =
  /sign(ed)?[\s-]?off|complete|\bloc\b|letter of completion|certificate of operation|expired|withdrawn|revoked|disapproved|cancel|closed/i;
const CLOSED_COMPLAINT = /clos|resolv|dismiss/i;
export const DOB_OPEN_STATUS = /active/i;
export const ECB_CLOSED_STATUS = /resolve|dismiss/i;
export const HPD_OPEN_STATUSES = ['Open', 'Active'];

export function isOpenViolation(v: Pick<Violation, 'source' | 'status'>): boolean {
  switch (v.source) {
    case 'dob':
    case 'dobsafety':
      return DOB_OPEN_STATUS.test(v.status);
    case 'ecb':
    case 'oath':
      return !ECB_CLOSED_STATUS.test(v.status);
    case 'hpd':
      return HPD_OPEN_STATUSES.includes(v.status);
    default:
      return !/resolv|clos|dismiss/i.test(v.status);
  }
}

/** Jobs stay open until signed off; individual permits also lapse once past their expiration date. */
export function isOpenPermit(p: Pick<PermitJob, 'status' | 'source' | 'expiresAt'>, today: Date = new Date()): boolean {
  if (CLOSED_PERMIT.test(p.status)) return false;
  const isPermit = p.source === 'bis-permit' || p.source === 'dobnow-permit';
  return !(isPermit && p.expiresAt && p.expiresAt.slice(0, 10) < today.toISOString().slice(0, 10));
}

export const isOpenComplaint = (c: Pick<Complaint, 'status'>): boolean => !CLOSED_COMPLAINT.test(c.status);

/** ISO date → the MMDDYY prefix DOB uses in violation numbers. */
const mmddyy = (iso: string) => `${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(2, 4)}`;

/**
 * Drops DOB NOW Safety rows that duplicate a BIS DOB violation in the same list. DOB mirrors many safety violations
 * into BIS as `V` + the safety number, where the number is MMDDYY + BIS type code + sequence ("042523LBLVIO09979" ↔
 * BIS V042523LBLVIO09979, type LBLVIO, issued 2023-04-25). BIS rows keep their ISN as sourceId, so the match is on
 * issue date + type code. DOB NOW-only violations ("VIO-…", and unmirrored ones) are kept.
 */
export function dropBisMirrors<T extends Pick<Violation, 'source' | 'sourceId' | 'issueDate' | 'code'>>(rows: T[]): T[] {
  const bis = rows.filter((r) => r.source === 'dob' && r.code);
  if (!bis.length) return rows;
  return rows.filter((r) => {
    if (r.source !== 'dobsafety' || r.sourceId.startsWith('VIO-')) return true;
    const date = r.sourceId.slice(0, 6);
    const rest = r.sourceId.slice(6);
    return !bis.some((d) => mmddyy(d.issueDate) === date && rest.startsWith(d.code!));
  });
}
