/** URL slugs, canonical paths and BBL formatting. */
import type { Borough, BoroCode } from '../types/entities.js';

export const BORO_BY_CODE: Record<BoroCode, Borough> = {
  '1': 'Manhattan',
  '2': 'Bronx',
  '3': 'Brooklyn',
  '4': 'Queens',
  '5': 'Staten Island',
};

export const CITY_BY_BORO: Record<Borough, string> = {
  Manhattan: 'New York',
  Bronx: 'Bronx',
  Brooklyn: 'Brooklyn',
  Queens: 'Queens',
  'Staten Island': 'Staten Island',
};

export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function buildingSlug(houseNo: string, street: string, borough: Borough): string {
  return slugify(`${houseNo} ${street} ${borough}`);
}

export function buildingPath(bin: string, slug?: string): string {
  return slug ? `/building/${bin}/${slug}` : `/building/${bin}`;
}

export function issuePath(violationId: string): string {
  return `/issue/${encodeURIComponent(violationId)}`;
}

/** Code page path; `key` comes from `codeKey`. */
export function codePath(key: string): string {
  return `/issue/code/${encodeURIComponent(key)}`;
}

/**
 * Violation code key: agency-namespaced (ECB `151` ≠ HPD order `151`) and URL-path-safe (`LL11/98` → `LL11_98`).
 */
export function codeKey(source: string, code: string): string {
  return `${source}-${code.trim().replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

/** `3012340056` → `3-01234-0056`. */
export function formatBbl(bbl: string): string {
  if (!/^\d{10}$/.test(bbl)) return bbl;
  return `${bbl[0]}-${bbl.slice(1, 6)}-${bbl.slice(6)}`;
}

/** Combine boro/block/lot parts (any padding) into a 10-digit BBL. */
export function toBbl(boro: string | number, block: string | number, lot: string | number): string | null {
  const b = String(boro).trim();
  const bl = String(block).trim().replace(/^0+/, '');
  const lt = String(lot).trim().replace(/^0+/, '');
  if (!/^[1-5]$/.test(b) || !/^\d{1,5}$/.test(bl || '0') || !/^\d{1,4}$/.test(lt || '0')) return null;
  return `${b}${(bl || '0').padStart(5, '0')}${(lt || '0').padStart(4, '0')}`;
}

/** Normalize an address for indexing / search: upper-case, collapse whitespace, common suffix abbreviations. */
const SUFFIXES: Record<string, string> = {
  AVENUE: 'AVE',
  STREET: 'ST',
  ROAD: 'RD',
  BOULEVARD: 'BLVD',
  PLACE: 'PL',
  PARKWAY: 'PKWY',
  DRIVE: 'DR',
  COURT: 'CT',
  LANE: 'LN',
  TERRACE: 'TER',
  WEST: 'W',
  EAST: 'E',
  NORTH: 'N',
  SOUTH: 'S',
};

/** Spelled-out ordinals used in NYC street names ("Fifth Avenue" ↔ "5 AVENUE" in city data). */
const ORDINAL_WORDS: Record<string, string> = {
  FIRST: '1', SECOND: '2', THIRD: '3', FOURTH: '4', FIFTH: '5', SIXTH: '6', SEVENTH: '7', EIGHTH: '8', NINTH: '9',
  TENTH: '10', ELEVENTH: '11', TWELFTH: '12', THIRTEENTH: '13', FOURTEENTH: '14', FIFTEENTH: '15', SIXTEENTH: '16',
  SEVENTEENTH: '17', EIGHTEENTH: '18', NINETEENTH: '19', TWENTIETH: '20',
};

export function normalizeAddress(input: string): string {
  return input
    .toUpperCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\b(\d+)(ST|ND|RD|TH)\b/g, '$1')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ORDINAL_WORDS[w] ?? SUFFIXES[w] ?? w)
    .join(' ');
}

const LOCALITY = new Set(['MANHATTAN', 'BROOKLYN', 'BRONX', 'QUEENS', 'NY', 'NYC', 'USA', 'US']);
const LOCALITY_PAIRS = new Set(['NEW YORK', 'STATEN ISLAND', 'THE BRONX', 'LONG ISLAND CITY']);

/**
 * Search input → address prefix: drops everything after the first comma ("350 5th Ave, Manhattan, NY 10118") and
 * trailing borough / city / state / ZIP words typed without commas. A street that is itself named after a locality
 * ("1 NEW YORK AVE") keeps its name because only trailing words after the street are removed.
 */
export function normalizeSearchQuery(input: string): string {
  const head = input.includes(',') && /\d/.test(input.split(',')[0]) ? input.split(',')[0] : input;
  const words = normalizeAddress(head).split(' ');
  while (words.length > 2) {
    const last = words[words.length - 1];
    const pair = words.slice(-2).join(' ');
    const triple = words.slice(-3).join(' ');
    if (/^\d{5}(-\d{4})?$/.test(last) || LOCALITY.has(last)) words.pop();
    else if (LOCALITY_PAIRS.has(pair) && words.length > 3) words.splice(-2);
    else if (LOCALITY_PAIRS.has(triple) && words.length > 4) words.splice(-3);
    else break;
  }
  return words.join(' ');
}

/** URL-safe violation id ↔ Mongo _id (`ecb-35912345X` ↔ `ecb:35912345X`). */
export function violationIdToDocId(violationId: string): string {
  const i = violationId.indexOf('-');
  return `${violationId.slice(0, i)}:${violationId.slice(i + 1)}`;
}

export function docIdToViolationId(docId: string): string {
  const i = docId.indexOf(':');
  return `${docId.slice(0, i)}-${docId.slice(i + 1)}`;
}

export function titleCase(input: string): string {
  return input.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}
