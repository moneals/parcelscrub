/**
 * Violation normalizers → `violations` (`_id` = `${source}:${sourceId}`).
 * Field names follow the NYC Open Data schemas; candidates are listed because columns get renamed.
 * Field names verified against the live SODA schemas on 2026-12-04 (3h2n-5cm9, 6bgk-3dad, 855j-jady, wvxf-dwi5,
 * tb8q-a3ar, jz4z-kudi). ingest_state.schemaHash still warns on future drift.
 */
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { maskPersonName } from '../../../shared/domain/mask.js';
import { bbl, bblFromParts, bin, clean, d, fullName, n, s, upsert, type Normalizer } from './common.js';

const V = COLLECTIONS.violations;

/** DOB Violations (3h2n-5cm9). violation_category e.g. "V-DOB VIOLATION - ACTIVE" / "V*-DOB VIOLATION - Resolved". */
export const dobViolations: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'isn_dob_bis_viol', 'number', 'violation_number');
  if (!b || !id) return [];
  const category = s(row, 'violation_category') ?? '';
  const status = /resolved|dismiss/i.test(category) ? 'Resolved' : /active/i.test(category) ? 'Active' : category || 'Unknown';
  return [
    upsert(V, `dob:${id}`, clean({
      source: 'dob',
      sourceId: id,
      bin: b,
      bbl: bbl(row) ?? bblFromParts(row),
      issueDate: d(row, 'issue_date') ?? '1900-01-01',
      status,
      code: s(row, 'violation_type_code'),
      description: s(row, 'description', 'violation_type') ?? 'DOB violation',
      class: s(row, 'violation_type'),
      ecbNumber: s(row, 'ecb_number'),
      dispositionDate: d(row, 'disposition_date'),
    }), [b]),
  ];
};

/** DOB ECB Violations (6bgk-3dad) — balance due, hearing status, infraction code. */
export const ecbViolations: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'ecb_violation_number');
  if (!b || !id) return [];
  const st = s(row, 'ecb_violation_status') ?? '';
  return [
    upsert(V, `ecb:${id}`, clean({
      source: 'ecb',
      sourceId: id,
      bin: b,
      bbl: bbl(row) ?? bblFromParts(row),
      issueDate: d(row, 'issue_date', 'served_date') ?? '1900-01-01',
      status: /resolve/i.test(st) ? 'Resolved' : s(row, 'hearing_status') ?? (st || 'Active'),
      code: s(row, 'infraction_code1'),
      description: s(row, 'violation_description', 'section_law_description1') ?? 'ECB violation',
      penaltyUsd: n(row, 'penality_imposed', 'penalty_imposed'),
      balanceDueUsd: n(row, 'balance_due'),
      hearing: clean({ date: d(row, 'hearing_date'), result: s(row, 'hearing_status'), location: s(row, 'boro') }),
      class: s(row, 'severity'),
      respondentName: s(row, 'respondent_name'),
      respondentMasked: maskPersonName(s(row, 'respondent_name')),
    }), [b]),
  ];
};

/** DOB Safety Violations (855j-jady). */
export const dobSafetyViolations: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'violation_number');
  if (!b || !id) return [];
  return [
    upsert(V, `dobsafety:${id}`, clean({
      source: 'dobsafety',
      sourceId: id,
      bin: b,
      bbl: bbl(row),
      issueDate: d(row, 'violation_issue_date', 'issue_date') ?? '1900-01-01',
      status: s(row, 'violation_status') ?? 'Active',
      code: s(row, 'violation_type'),
      description: s(row, 'violation_remarks', 'violation_type') ?? 'DOB NOW Safety violation',
      penaltyUsd: n(row, 'penalty_amount', 'civil_penalty'),
    }), [b]),
  ];
};

/** HPD Housing Maintenance Code Violations (wvxf-dwi5). */
export const hpdViolations: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'violationid');
  if (!b || !id) return [];
  return [
    upsert(V, `hpd:${id}`, clean({
      source: 'hpd',
      sourceId: id,
      bin: b,
      bbl: bbl(row),
      issueDate: d(row, 'novissueddate', 'inspectiondate') ?? '1900-01-01',
      status: s(row, 'violationstatus') === 'Close' ? 'Closed' : 'Open',
      code: s(row, 'ordernumber'),
      description: s(row, 'novdescription') ?? 'HPD violation',
      class: s(row, 'class'),
      currentStatus: s(row, 'currentstatus'),
    }), [b]),
  ];
};

/** HPD Order to Repair/Vacate (tb8q-a3ar) → `violations` with class VACATE (feeds summary.vacate, plan R8). */
export const hpdVacateOrders: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'vacate_order_number');
  if (!b || !id) return [];
  const rescinded = d(row, 'rescind_date', 'actual_rescind_date');
  return [
    upsert(V, `hpd:vacate-${id}`, clean({
      source: 'hpd',
      sourceId: `vacate-${id}`,
      bin: b,
      bbl: bbl(row),
      issueDate: d(row, 'vacate_effective_date') ?? '1900-01-01',
      status: rescinded ? 'Rescinded' : 'Active',
      class: 'VACATE',
      description: `${s(row, 'vacate_type') ?? 'Vacate'} order — ${s(row, 'primary_vacate_reason') ?? 'reason not stated'}`,
      vacateScope: s(row, 'vacate_type'),
    }), [b]),
  ];
};

/**
 * OATH Hearings Division Case Status (jz4z-kudi), filtered to DOB → hearing/penalty fields on `ecb:{ticket}`.
 * OATH zero-pads DOB tickets to 10 characters ("034044233R") while DOB ECB numbers carry no leading zero ("34044233R").
 */
export const oathHearings: Normalizer = (row) => {
  const agency = s(row, 'issuing_agency') ?? '';
  const ticket = s(row, 'ticket_number')?.replace(/^0+/, '');
  if (!ticket || !/BUILDINGS|DOB/i.test(agency)) return [];
  const name = fullName(row, ['respondent_first_name'], ['respondent_last_name']);
  return [
    {
      collection: V,
      op: {
        updateOne: {
          filter: { _id: `ecb:${ticket}` },
          update: {
            $set: clean({
              'hearing.date': d(row, 'hearing_date'),
              'hearing.result': s(row, 'hearing_result', 'hearing_status'),
              'hearing.location': s(row, 'violation_location_borough'),
              penaltyUsd: n(row, 'penalty_imposed'),
              balanceDueUsd: n(row, 'balance_due'),
              oathStatus: s(row, 'hearing_status'),
              respondentMasked: maskPersonName(name),
              updatedAt: new Date().toISOString(),
            }),
          },
          upsert: false,
        },
      },
      // BIN unknown from OATH rows; recompute is triggered when the ECB row itself changes.
      dirtyBins: [],
    },
  ];
};
