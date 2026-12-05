/** Permit / job normalizers → `permits_jobs` (`_id` = `${source}:${jobOrPermitNo}`). Applicant names are masked. */
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { maskPersonName } from '../../../shared/domain/mask.js';
import { bin, clean, d, fullName, s, upsert, type Normalizer } from './common.js';

const P = COLLECTIONS.permitsJobs;

/** DOB NOW: Build – Job Application Filings (w9ak-ipjd). */
export const dobNowJobs: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'job_filing_number');
  if (!b || !id) return [];
  return [
    upsert(P, `dobnow-job:${id}`, clean({
      source: 'dobnow-job',
      bin: b,
      jobType: s(row, 'job_type'),
      workType: s(row, 'work_type', 'work_on_floor'),
      status: s(row, 'filing_status', 'current_status') ?? 'Unknown',
      filedAt: d(row, 'filing_date'),
      applicantMasked: maskPersonName(fullName(row, ['applicant_first_name'], ['applicant_last_name'])),
      description: s(row, 'job_description'),
    }), [b]),
  ];
};

/** DOB NOW: Build – Approved Permits (rbx6-tga4). */
export const dobNowPermits: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'work_permit', 'job_filing_number');
  if (!b || !id) return [];
  return [
    upsert(P, `dobnow-permit:${id}`, clean({
      source: 'dobnow-permit',
      bin: b,
      jobType: s(row, 'job_type', 'filing_reason'),
      workType: s(row, 'work_type'),
      status: s(row, 'permit_status') ?? 'Unknown',
      filedAt: d(row, 'approved_date', 'issued_date'),
      issuedAt: d(row, 'issued_date'),
      expiresAt: d(row, 'expired_date'),
      applicantMasked: maskPersonName(fullName(row, ['applicant_first_name'], ['applicant_last_name'])),
      description: s(row, 'job_description'),
    }), [b]),
  ];
};

/** Optional DOB NOW datasets share a generic mapping. Verified 2026-12-04:
 * Limited Alteration (xxbr-ypig) uses `location_bin`, `job_number`+`filing_number`, `filing_type_name`,
 * `filing_status_name`, `work_type_name`; Electrical (dm9a-ab7w) uses `bin`, `job_filing_number`, `filing_status`. */
export const dobNowOther: Normalizer = (row) => {
  const b = bin(row, 'bin', 'location_bin');
  const id = s(row, 'job_filing_number', 'permit_number', 'job_number', 'filing_number');
  if (!b || !id) return [];
  return [
    upsert(P, `dobnow-job:${id}`, clean({
      source: 'dobnow-job',
      bin: b,
      jobType: s(row, 'job_type', 'filing_type', 'filing_type_name') ?? 'Other',
      workType: s(row, 'work_type', 'work_type_name'),
      status: s(row, 'filing_status', 'filing_status_name', 'job_status') ?? 'Unknown',
      filedAt: d(row, 'filing_date', 'job_start_date'),
      issuedAt: d(row, 'permit_issued_date'),
      description: s(row, 'job_description', 'proposed_work_summary'),
    }), [b]),
  ];
};

/** BIS: DOB Job Application Filings (ic3t-wcy2). */
export const bisJobs: Normalizer = (row) => {
  const b = bin(row, 'bin__', 'bin');
  const job = s(row, 'job__', 'job_');
  if (!b || !job) return [];
  const doc = s(row, 'doc__', 'doc_') ?? '01';
  return [
    upsert(P, `bis-job:${job}-${doc}`, clean({
      source: 'bis-job',
      bin: b,
      jobType: s(row, 'job_type'),
      status: s(row, 'job_status_descrp', 'job_status') ?? 'Unknown',
      filedAt: d(row, 'pre__filing_date', 'pre_filing_date'),
      applicantMasked: maskPersonName(fullName(row, ["applicant_s_first_name"], ["applicant_s_last_name"])),
      description: s(row, 'job_description'),
    }), [b]),
  ];
};

/** BIS: DOB Permit Issuance (ipu4-2q9a). */
export const bisPermits: Normalizer = (row) => {
  const b = bin(row, 'bin__', 'bin');
  const job = s(row, 'job__', 'job_');
  if (!b || !job) return [];
  const seq = s(row, 'permit_sequence__', 'permit_si_no') ?? '1';
  return [
    upsert(P, `bis-permit:${job}-${seq}`, clean({
      source: 'bis-permit',
      bin: b,
      jobType: s(row, 'job_type'),
      workType: s(row, 'work_type', 'permit_type'),
      status: s(row, 'permit_status') ?? 'Unknown',
      filedAt: d(row, 'filing_date'),
      issuedAt: d(row, 'issuance_date'),
      expiresAt: d(row, 'expiration_date'),
      applicantMasked: maskPersonName(fullName(row, ["permittee_s_first_name"], ["permittee_s_last_name"])),
    }), [b]),
  ];
};
