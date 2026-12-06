/** Record → masked table row, shared by the summary teaser (ingest) and the free open-record lists (API). */
import type { Complaint, PermitJob, TeaserEvent, Violation } from '../types/entities.js';
import { maskRecordNo } from './mask.js';

export function violationEvent(v: Violation): TeaserEvent {
  return {
    date: v.issueDate,
    source: v.source === 'ecb' ? 'OATH/ECB' : v.source === 'dobsafety' ? 'DOB NOW' : v.source.toUpperCase(),
    record: maskRecordNo(v.sourceId),
    description: v.description,
    status: v.status,
    amountUsd: v.balanceDueUsd ?? v.penaltyUsd ?? null,
  };
}

export function permitEvent(p: PermitJob): TeaserEvent {
  return {
    date: p.filedAt ?? p.issuedAt ?? '',
    source: p.source.startsWith('dobnow') ? 'DOB NOW' : 'DOB',
    record: maskRecordNo(p._id.split(':')[1] ?? p._id),
    description: [p.jobType, p.workType, p.description].filter(Boolean).join(' — ') || 'Permit / job filing',
    status: p.status,
    amountUsd: null,
  };
}

export function complaintEvent(c: Complaint): TeaserEvent {
  return {
    date: c.receivedAt,
    source: c.source.toUpperCase(),
    record: maskRecordNo(c._id.split(':')[1] ?? c._id, 2, 0),
    description: `Complaint: ${c.category}`,
    status: c.status,
    amountUsd: null,
  };
}
