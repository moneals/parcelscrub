/**
 * Dataset registry (Socrata IDs checked against the NYC Open Data catalog on 2026-12-04, plan §4).
 * strategy: system-watermark (`:updated_at`) → business-date → hash-diff fallback (plan R5);
 * full-refresh datasets are reloaded nightly.
 */
import type { CollectionName } from '../../../shared/db/collections.js';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import type { DatasetStrategy } from '../../../shared/types/entities.js';
import type { Normalizer } from '../normalize/common.js';
import { dobSafetyViolations, dobViolations, ecbViolations, hpdVacateOrders, hpdViolations, oathHearings } from '../normalize/violations.js';
import { bisJobs, bisPermits, dobNowJobs, dobNowOther, dobNowPermits } from '../normalize/permits.js';
import { dobComplaints, hpdComplaints, sr311 } from '../normalize/complaints.js';
import { facadeFilings, ll84Benchmarking, parkingFilings } from '../normalize/localLaws.js';
import { addressPoint, coBis, coDobNow, footprints, lpcBuildings, pluto } from '../normalize/reference.js';

export type Schedule = 'delta' | 'nightly' | 'manual';

export interface DatasetDef {
  id: string;
  name: string;
  collection: CollectionName;
  normalize: Normalizer;
  strategy: DatasetStrategy;
  schedule: Schedule;
  /** Optional SODA `$where` filter applied to every pull (e.g. OATH → DOB only). */
  where?: string;
  /** Business-date column for the `business-date` strategy. */
  businessDateField?: string;
  optional?: boolean;
  /**
   * Columns for the backfill. When set (or `where` is set), backfill streams the SODA `/resource` CSV export
   * instead of the full `rows.csv` — needed for geometry-heavy datasets whose full export times out (HTTP 503).
   */
  bulkSelect?: string;
  /** Reference datasets must load before record datasets (BIN list / PAD). */
  order: number;
}

const C = COLLECTIONS;

export const DATASETS: DatasetDef[] = [
  // ---- reference (load first) ----
  { id: '5zhs-2jue', name: 'BUILDING footprints (canonical BIN list)', collection: C.buildings, normalize: footprints, strategy: 'full-refresh', schedule: 'nightly', bulkSelect: 'bin,base_bbl,mappluto_bbl,construction_year,height_roof', order: 0 },
  { id: '64uk-42ks', name: 'PLUTO', collection: C.buildings, normalize: pluto, strategy: 'full-refresh', schedule: 'nightly', order: 1 },
  { id: 'uf93-f8nk', name: 'AddressPoint (PAD)', collection: C.buildings, normalize: addressPoint, strategy: 'full-refresh', schedule: 'nightly', order: 1 },
  { id: 'gpmc-yuvp', name: 'LPC Individual Landmark & Historic District Building Database', collection: C.buildings, normalize: lpcBuildings, strategy: 'full-refresh', schedule: 'nightly', order: 2 },
  // ---- DOB / BIS ----
  { id: 'w9ak-ipjd', name: 'DOB NOW: Build – Job Application Filings', collection: C.permitsJobs, normalize: dobNowJobs, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: 'rbx6-tga4', name: 'DOB NOW: Build – Approved Permits', collection: C.permitsJobs, normalize: dobNowPermits, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: 'xxbr-ypig', name: 'DOB NOW: Limited Alteration Applications', collection: C.permitsJobs, normalize: dobNowOther, strategy: 'system-watermark', schedule: 'delta', optional: true, order: 10 },
  { id: 'dm9a-ab7w', name: 'DOB NOW: Electrical Permit Applications', collection: C.permitsJobs, normalize: dobNowOther, strategy: 'system-watermark', schedule: 'delta', optional: true, order: 10 },
  { id: 'ic3t-wcy2', name: 'DOB Job Application Filings (BIS)', collection: C.permitsJobs, normalize: bisJobs, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: 'ipu4-2q9a', name: 'DOB Permit Issuance (BIS)', collection: C.permitsJobs, normalize: bisPermits, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: '3h2n-5cm9', name: 'DOB Violations', collection: C.violations, normalize: dobViolations, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: '6bgk-3dad', name: 'DOB ECB Violations', collection: C.violations, normalize: ecbViolations, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: '855j-jady', name: 'DOB Safety Violations', collection: C.violations, normalize: dobSafetyViolations, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: 'jz4z-kudi', name: 'OATH Hearings Division Case Status (DOB)', collection: C.violations, normalize: oathHearings, strategy: 'system-watermark', schedule: 'delta', where: "upper(issuing_agency) like '%BUILDINGS%'", order: 11 },
  { id: 'eabe-havv', name: 'DOB Complaints Received', collection: C.complaints, normalize: dobComplaints, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  // ---- 311 ----
  { id: 'erm2-nwe9', name: '311 Service Requests 2020–Present', collection: C.complaints, normalize: sr311, strategy: 'system-watermark', schedule: 'delta', order: 12 },
  { id: '76ig-c548', name: '311 Service Requests 2010–2019 (one-time)', collection: C.complaints, normalize: sr311, strategy: 'full-refresh', schedule: 'manual', order: 12 },
  // ---- HPD ----
  { id: 'wvxf-dwi5', name: 'HPD Housing Maintenance Code Violations', collection: C.violations, normalize: hpdViolations, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: 'tb8q-a3ar', name: 'HPD Order to Repair/Vacate Orders', collection: C.violations, normalize: hpdVacateOrders, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: 'ygpa-z7cr', name: 'HPD Complaints and Problems', collection: C.complaints, normalize: hpdComplaints, strategy: 'system-watermark', schedule: 'delta', optional: true, order: 12 },
  // ---- Local Laws ----
  { id: 'xubg-57si', name: 'DOB NOW: Safety – Facades Compliance Filings (LL11/FISP)', collection: C.llFilings, normalize: facadeFilings, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: '9ycp-w8r6', name: 'DOB NOW: Safety – Parking Structure Compliance Filings (LL126)', collection: C.llFilings, normalize: parkingFilings, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: '5zyy-y8am', name: 'LL84 Benchmarking 2022–Present', collection: C.llFilings, normalize: ll84Benchmarking, strategy: 'full-refresh', schedule: 'nightly', order: 10 },
  // ---- Certificates of Occupancy ----
  { id: 'bs8b-p36w', name: 'DOB Certificate of Occupancy (BIS)', collection: C.certificates, normalize: coBis, strategy: 'system-watermark', schedule: 'delta', order: 10 },
  { id: 'pkdm-hqz6', name: 'DOB NOW: Certificate of Occupancy', collection: C.certificates, normalize: coDobNow, strategy: 'system-watermark', schedule: 'delta', order: 10 },
];

export function getDataset(id: string): DatasetDef {
  const ds = DATASETS.find((x) => x.id === id);
  if (!ds) throw new Error(`Unknown dataset '${id}'. Known: ${DATASETS.map((x) => x.id).join(', ')}`);
  return ds;
}

export const byOrder = (a: DatasetDef, b: DatasetDef) => a.order - b.order;
