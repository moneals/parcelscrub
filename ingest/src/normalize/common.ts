import type { AnyBulkWriteOperation, Document } from 'mongodb';
import type { CollectionName } from '../../../shared/db/collections.js';

export type Row = Record<string, unknown>;

/** Documents keyed by string _id (all parcelscrub collections). */
export interface StrDoc extends Document {
  _id: string;
}

export interface NormalizedOp {
  collection: CollectionName;
  op: AnyBulkWriteOperation<StrDoc>;
  /** BINs whose summary must be recomputed. */
  dirtyBins: string[];
  /** Lot-level rows (e.g. 311) — resolved to BINs through `buildings.bbl` (PAD). */
  dirtyBbls?: string[];
}

export type Normalizer = (row: Row) => NormalizedOp[];

/** First non-empty string value among candidate field names (Socrata field names vary by dataset/version). */
export function s(row: Row, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return undefined;
}

export function n(row: Row, ...keys: string[]): number | undefined {
  const v = s(row, ...keys);
  if (v === undefined) return undefined;
  const num = Number(v.replace(/[$,]/g, ''));
  return Number.isFinite(num) ? num : undefined;
}

/** Normalizes Socrata dates (ISO floating timestamp, YYYYMMDD, MM/DD/YYYY) to `YYYY-MM-DD`. */
export function d(row: Row, ...keys: string[]): string | undefined {
  const v = s(row, ...keys);
  if (!v) return undefined;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  // Two-digit years, e.g. DOB NOW CO "02/15/22 11:08:46 AM"; up to next year → 20xx, otherwise 19xx.
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2})(?!\d)/.exec(v);
  if (m) {
    const yy = Number(m[3]);
    const century = yy <= (new Date().getUTCFullYear() % 100) + 1 ? 2000 : 1900;
    return `${century + yy}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  return undefined;
}

/** Valid, non-placeholder BIN (DOB uses X000000 "million BINs" as placeholders). */
export function bin(row: Row, ...keys: string[]): string | undefined {
  const v = s(row, ...(keys.length ? keys : ['bin', 'bin__', 'bin_number']));
  if (!v) return undefined;
  const digits = v.replace(/\D/g, '');
  if (!/^[1-5]\d{6}$/.test(digits) || /^[1-5]000000$/.test(digits)) return undefined;
  return digits;
}

export function bbl(row: Row, ...keys: string[]): string | undefined {
  const v = s(row, ...(keys.length ? keys : ['bbl']));
  if (!v) return undefined;
  const digits = v.replace(/\.0+$/, '').replace(/\D/g, '');
  return /^[1-5]\d{9}$/.test(digits) ? digits : undefined;
}

/** BBL from separate boro / block / lot columns (DOB BIS datasets: boro "1", block "00835", lot "00041"). */
export function bblFromParts(row: Row, boroKey = 'boro', blockKey = 'block', lotKey = 'lot'): string | undefined {
  const boro = s(row, boroKey);
  const block = s(row, blockKey)?.replace(/\D/g, '');
  const lot = s(row, lotKey)?.replace(/\D/g, '');
  if (!boro || !/^[1-5]$/.test(boro) || !block || !lot) return undefined;
  const v = `${boro}${block.slice(-5).padStart(5, '0')}${lot.slice(-4).padStart(4, '0')}`;
  return /^[1-5]\d{9}$/.test(v) ? v : undefined;
}

export function upsert(collection: CollectionName, _id: string, doc: Document, dirtyBins: string[], dirtyBbls?: string[]): NormalizedOp {
  return {
    collection,
    op: { updateOne: { filter: { _id }, update: { $set: { ...doc, updatedAt: new Date().toISOString() } }, upsert: true } },
    dirtyBins,
    dirtyBbls,
  };
}

/** Strip undefined so `$set` never writes nulls for absent fields. */
export function clean<T extends Document>(doc: T): T {
  return Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== undefined)) as T;
}

export function fullName(row: Row, first: string[], last: string[]): string | undefined {
  const name = [s(row, ...first), s(row, ...last)].filter(Boolean).join(' ');
  return name || undefined;
}
