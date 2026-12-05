import type { Complaint, PermitJob, Violation } from '../types/entities.js';

/** Single source of truth for "is this record still open?" — used by the scorecard and the dossier PDF. */

const CLOSED_PERMIT =
  /sign(ed)?[\s-]?off|complete|\bloc\b|letter of completion|certificate of operation|expired|withdrawn|revoked|disapproved|cancel|closed/i;
const CLOSED_COMPLAINT = /clos|resolv|dismiss/i;

export function isOpenViolation(v: Pick<Violation, 'source' | 'status'>): boolean {
  switch (v.source) {
    case 'dob':
    case 'dobsafety':
      return /active/i.test(v.status);
    case 'ecb':
    case 'oath':
      return !/resolve|dismiss/i.test(v.status);
    case 'hpd':
      return v.status === 'Open' || v.status === 'Active';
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
