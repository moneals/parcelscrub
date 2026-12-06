/**
 * Reference / building-profile normalizers → `buildings` (`_id` = BIN) and `certificates`.
 * Footprints = canonical BIN list; PLUTO enriches by BBL (lot-level); AddressPoint (PAD) adds AKAs;
 * LPC adds landmark status; CO datasets feed `certificates` + `buildings.co`.
 */
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { BORO_BY_CODE, buildingSlug, normalizeAddress, titleCase } from '../../../shared/domain/slug.js';
import type { BoroCode } from '../../../shared/types/entities.js';
import { bbl, bin, clean, d, n, s, type NormalizedOp, type Normalizer } from './common.js';

const B = COLLECTIONS.buildings;
const now = () => new Date().toISOString();

/** BUILDING footprints (5zhs-2jue) — creates/refreshes every BIN. */
export const footprints: Normalizer = (row) => {
  const b = bin(row);
  const lot = bbl(row, 'base_bbl', 'mappluto_bbl', 'mpluto_bbl', 'bbl');
  if (!b || !lot) return [];
  const boro = lot[0] as BoroCode;
  return [
    {
      collection: B,
      op: {
        updateOne: {
          filter: { _id: b },
          update: {
            $set: clean({
              bin: b,
              bbl: lot,
              boro,
              borough: BORO_BY_CODE[boro],
              block: String(Number(lot.slice(1, 6))),
              lot: String(Number(lot.slice(6))),
              'footprint.constructionYear': n(row, 'cnstrct_yr', 'construction_year'),
              'footprint.heightRoof': n(row, 'heightroof', 'height_roof'),
              updatedAt: now(),
            }),
            $setOnInsert: { akas: [], slug: b },
          },
          upsert: true,
        },
      },
      dirtyBins: [b],
    },
  ];
};

/** PLUTO (64uk-42ks) — lot-level attributes applied to every BIN on the BBL; also primary address + slug. */
export const pluto: Normalizer = (row) => {
  const lot = bbl(row);
  if (!lot) return [];
  const boro = lot[0] as BoroCode;
  const borough = BORO_BY_CODE[boro];
  const addr = s(row, 'address');
  const m = addr ? /^(\S*\d\S*)\s+(.+)$/.exec(addr) : null;
  const houseNo = m?.[1];
  const street = m?.[2];
  const ops: NormalizedOp[] = [
    {
      collection: B,
      op: {
        updateMany: {
          filter: { bbl: lot },
          update: {
            $set: clean({
              'pluto.yearBuilt': n(row, 'yearbuilt'),
              'pluto.floors': n(row, 'numfloors'),
              'pluto.unitsRes': n(row, 'unitsres'),
              'pluto.bldgClass': s(row, 'bldgclass'),
              'pluto.zoning': s(row, 'zonedist1'),
              'pluto.cd': s(row, 'cd'),
              'landmark.historicDistrict': s(row, 'histdist'),
              'geo.lat': n(row, 'latitude'),
              'geo.lng': n(row, 'longitude'),
              ...(houseNo && street
                ? {
                    address: { houseNo, street: street.toUpperCase(), zip: s(row, 'zipcode') ?? '', norm: normalizeAddress(`${houseNo} ${street}`) },
                    slug: buildingSlug(houseNo, titleCase(street), borough),
                  }
                : {}),
              updatedAt: now(),
            }),
          },
        },
      },
      dirtyBins: [],
      dirtyBbls: [lot],
    },
  ];
  return ops;
};

/** AddressPoint (uf93-f8nk) — every address on a BIN becomes an AKA (search + display). */
export const addressPoint: Normalizer = (row) => {
  const b = bin(row);
  const houseNo = s(row, 'h_no', 'house_number', 'hnum_lo');
  const street = s(row, 'full_stree', 'full_street_name', 'street_name');
  if (!b || !houseNo || !street) return [];
  const label = titleCase(`${houseNo} ${street}`);
  return [
    {
      collection: B,
      op: {
        updateOne: {
          filter: { _id: b },
          update: { $addToSet: { akas: { label, norm: normalizeAddress(`${houseNo} ${street}`) } } },
        },
      },
      dirtyBins: [],
    },
  ];
};

/** LPC Individual Landmark & Historic District Building Database (gpmc-yuvp).
 * Verified 2026-12-04: `hist_dist` = "Individual Landmark" or the district name; `lm_new`/`lm_orig` = landmark name or "0". */
export const lpcBuildings: Normalizer = (row) => {
  const b = bin(row, 'bin', 'bin_number');
  if (!b) return [];
  const nz = (v: string | undefined) => (v && v !== '0' ? v : undefined);
  const dist = nz(s(row, 'hist_dist', 'hist_distr', 'historic_district'));
  const landmarkName = nz(s(row, 'lm_new', 'lm_orig'));
  const individual = /individual/i.test(dist ?? '') || !!landmarkName;
  return [
    {
      collection: B,
      op: {
        updateOne: {
          filter: { _id: b },
          update: {
            $set: clean({
              'landmark.individual': individual,
              'landmark.historicDistrict': dist && !/individual/i.test(dist) ? dist : undefined,
              'landmark.name': landmarkName,
              'landmark.lpcNo': s(row, 'lpc_number', 'lp_number'),
            }),
          },
        },
      },
      dirtyBins: [b],
    },
  ];
};

function coOps(b: string, coNo: string, source: string, type: 'final' | 'temporary', issuedAt: string, occupancy?: string): NormalizedOp[] {
  return [
    {
      collection: COLLECTIONS.certificates,
      op: {
        updateOne: {
          filter: { _id: `${source}:${coNo}` },
          update: { $set: clean({ bin: b, type, issuedAt, occupancy, updatedAt: now() }) },
          upsert: true,
        },
      },
      dirtyBins: [b],
    },
    {
      collection: B,
      op: {
        updateOne: {
          filter: { _id: b, $or: [{ 'co.issued': { $exists: false } }, { 'co.issued': { $lt: issuedAt } }] },
          update: { $set: { co: { exists: true, latestNo: coNo, issued: issuedAt } } },
        },
      },
      dirtyBins: [],
    },
  ];
}

/** DOB Certificate of Occupancy — BIS (bs8b-p36w). */
export const coBis: Normalizer = (row) => {
  const b = bin(row);
  const coNo = s(row, 'job_number', 'c_o_number', 'job_');
  const issued = d(row, 'c_o_issue_date', 'co_issue_date');
  if (!b || !coNo || !issued) return [];
  const type = /temp/i.test(s(row, 'issue_type', 'application_status_raw') ?? '') ? 'temporary' : 'final';
  return coOps(b, coNo, 'bis', type, issued, s(row, 'pr_occupancy', 'occupancy'));
};

/** DOB NOW: Certificate of Occupancy (pkdm-hqz6). */
export const coDobNow: Normalizer = (row) => {
  const b = bin(row);
  const coNo = s(row, 'c_of_o_number', 'job_filing_name', 'job_filing_number');
  const issued = d(row, 'c_of_o_issuance_date', 'issuance_date');
  if (!b || !coNo || !issued) return [];
  const type = /temp/i.test(s(row, 'c_of_o_filing_type', 'c_o_filing_type', 'filing_type') ?? '') ? 'temporary' : 'final';
  return coOps(b, coNo, 'dobnow', type, issued);
};
