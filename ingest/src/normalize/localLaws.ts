/** Local Law filings → `ll_filings` (`_id` = `${law}:${filingId}`). */
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { bbl, bin, clean, d, n, s, upsert, type Normalizer } from './common.js';

const L = COLLECTIONS.llFilings;

/** LL11 / FISP — DOB NOW: Safety Facades Compliance Filings (xubg-57si). */
export const facadeFilings: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'tr6_no', 'control_no', 'filing_number');
  if (!b || !id) return [];
  return [
    upsert(L, `ll11:${id}`, clean({
      bin: b,
      law: 'll11',
      cycle: s(row, 'cycle', 'sub_cycle'),
      status: (s(row, 'current_status', 'filing_status') ?? '').toUpperCase() || undefined,
      filedAt: d(row, 'filing_date', 'submitted_on'),
      dueDate: d(row, 'cycle_end_date'),
    }), [b]),
  ];
};

/** LL126 — DOB NOW: Safety Parking Structure Compliance Filings (9ycp-w8r6).
 * Verified 2026-12-04: `filing_name` (PSID…), `pips_cycle`/`pips_sub_cycle`, `filing_status` (Safe/SREM/Unsafe),
 * `report_status`, `complience_report_created` [sic]. */
export const parkingFilings: Normalizer = (row) => {
  const b = bin(row);
  const id = s(row, 'filing_name', 'tr8_no', 'control_no', 'filing_number');
  if (!b || !id) return [];
  const cycle = [s(row, 'pips_cycle', 'cycle'), s(row, 'pips_sub_cycle', 'sub_cycle')].filter(Boolean).join('/') || undefined;
  return [
    upsert(L, `ll126:${id}`, clean({
      bin: b,
      law: 'll126',
      cycle,
      status: (s(row, 'filing_status', 'current_status', 'condition') ?? '').toUpperCase() || undefined,
      filedAt: d(row, 'complience_report_created', 'compliance_report_created', 'filing_date', 'submitted_on'),
      dueDate: d(row, 'next_due_date', 'cycle_end_date'),
    }), [b]),
  ];
};

/** LL84 Benchmarking 2022–Present (5zyy-y8am) — emissions feed the LL97 penalty estimate.
 * Verified 2026-12-04: Socrata truncates long column names (`nyc_building_identification`,
 * `nyc_borough_block_and_lot` = "1-00835-0041", `total_location_based_ghg` = tCO2e, `_1` = intensity). */
export const ll84Benchmarking: Normalizer = (row) => {
  // May hold several BINs ("1015862;1015863") — use the first.
  const rawBin = s(row, 'nyc_building_identification', 'nyc_building_identification_number_bin', 'bin')?.split(/[;,\s]+/)[0];
  const b = bin({ bin: rawBin });
  const id = s(row, 'property_id');
  const year = s(row, 'report_year', 'calendar_year') ?? 'latest';
  if (!b || !id) return [];
  return [
    upsert(L, `ll84:${id}-${year}`, clean({
      bin: b,
      law: 'll84',
      cycle: year,
      filedAt: d(row, 'report_submission_date', 'report_generation_date', 'generation_date'),
      metrics: clean({
        bbl: bbl(row, 'nyc_borough_block_and_lot', 'nyc_borough_block_and_lot_bbl', 'bbl') ?? '',
        ghgTons: n(row, 'total_location_based_ghg', 'total_location_based_ghg_emissions_metric_tons_co2e'),
        grossFloorArea: n(row, 'property_gfa_self_reported', 'property_gfa_self_reported_ft', 'largest_property_use_type_1'),
        energyStarScore: n(row, 'energy_star_score'),
      }),
    }), [b]),
  ];
};
