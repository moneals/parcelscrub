/** Complaint normalizers → `complaints` (`_id` = `${source}:${id}`). 311 rows are lot-level (BBL) → PAD resolution. */
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { bbl, bin, clean, d, s, upsert, type Normalizer } from './common.js';

const C = COLLECTIONS.complaints;

/** Only building-relevant 311 complaint types are ingested (plan R6). */
export const BUILDING_311_TYPES = [
  'HEAT/HOT WATER', 'PLUMBING', 'PAINT/PLASTER', 'WATER LEAK', 'UNSANITARY CONDITION', 'DOOR/WINDOW', 'FLOORING/STAIRS',
  'ELECTRIC', 'ELEVATOR', 'GENERAL CONSTRUCTION/PLUMBING', 'Building/Use', 'Non-Construction', 'Special Enforcement',
  'Illegal Conversion', 'SAFETY', 'APPLIANCE', 'Scaffold Safety', 'Construction Safety Enforcement', 'Facade', 'Boilers',
];
const TYPES = new Set(BUILDING_311_TYPES.map((t) => t.toUpperCase()));

/** DOB Complaints Received (eabe-havv). */
export const dobComplaints: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'complaint_number');
  if (!b || !id) return [];
  return [
    upsert(C, `dob:${id}`, clean({
      source: 'dob',
      bin: b,
      category: s(row, 'complaint_category') ?? 'DOB complaint',
      receivedAt: d(row, 'date_entered') ?? '1900-01-01',
      status: s(row, 'status') ?? 'Unknown',
      disposition: s(row, 'disposition_code'),
      dispositionDate: d(row, 'disposition_date'),
      binResolution: 'exact',
    }), [b]),
  ];
};

/** 311 Service Requests (erm2-nwe9 / 76ig-c548): BBL-keyed; BIN attached later via PAD (resolveBin). */
export const sr311: Normalizer = (row) => {
  const type = (s(row, 'complaint_type') ?? '').toUpperCase();
  const lot = bbl(row);
  const id = s(row, 'unique_key');
  if (!id || !lot || !TYPES.has(type)) return [];
  return [
    upsert(C, `311:${id}`, clean({
      source: '311',
      bbl: lot,
      category: [s(row, 'complaint_type'), s(row, 'descriptor')].filter(Boolean).join(' — '),
      receivedAt: d(row, 'created_date') ?? '1900-01-01',
      status: s(row, 'status') ?? 'Unknown',
      disposition: s(row, 'resolution_description'),
      binResolution: 'lot',
    }), [], [lot]),
  ];
};

/** HPD Complaints and Problems (ygpa-z7cr) — optional, BBL-keyed. */
export const hpdComplaints: Normalizer = (row) => {
  const id = s(row, 'problem_id', 'complaint_id');
  const lot = bbl(row);
  const b = bin(row);
  if (!id || (!lot && !b)) return [];
  return [
    upsert(C, `hpd:${id}`, clean({
      source: 'hpd',
      bin: b,
      bbl: lot,
      category: [s(row, 'major_category', 'type'), s(row, 'minor_category')].filter(Boolean).join(' — ') || 'HPD complaint',
      receivedAt: d(row, 'received_date') ?? '1900-01-01',
      status: s(row, 'problem_status', 'complaint_status', 'status') ?? 'Unknown',
      binResolution: b ? 'exact' : 'lot',
    }), b ? [b] : [], b ? undefined : lot ? [lot] : undefined),
  ];
};
