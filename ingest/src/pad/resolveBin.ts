/**
 * PAD-based BIN resolution for lot-level rows (311 / HPD complaints carry BBL, not BIN — plan R6).
 * Single-BIN lots → `bin` + `binResolution: 'exact'`; multi-BIN lots stay lot-level and show on every BIN
 * of the lot (flagged in the UI). Returns all BINs that must be recomputed.
 */
import type { Db } from 'mongodb';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import type { Building } from '../../../shared/types/entities.js';

export async function binsForBbls(db: Db, bbls: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (bbls.length === 0) return out;
  const cursor = db
    .collection<Building>(COLLECTIONS.buildings)
    .find({ bbl: { $in: [...new Set(bbls)] } }, { projection: { _id: 1, bbl: 1 } });
  for await (const b of cursor) {
    const list = out.get(b.bbl) ?? [];
    list.push(b._id);
    out.set(b.bbl, list);
  }
  return out;
}

/**
 * Attach exact BINs to lot-level complaints on single-BIN lots; returns BINs to mark dirty.
 * With `idsByBbl`, only those complaint `_id`s are updated (an `_id` lookup instead of rescanning every complaint
 * on the lot) — used for freshly loaded complaint rows. Without it, all unresolved complaints on the lot are fixed
 * (used when a building record arrives for a lot).
 */
export async function resolveLotComplaints(db: Db, bbls: string[], idsByBbl?: Map<string, string[]>): Promise<string[]> {
  const map = await binsForBbls(db, bbls);
  const ops = [...map.entries()]
    .filter(([, bins]) => bins.length === 1)
    .map(([bbl, [bin]]) => ({
      updateMany: {
        filter: {
          ...(idsByBbl ? { _id: { $in: idsByBbl.get(bbl) ?? [] } } : {}),
          bbl,
          binResolution: 'lot' as const,
          bin: { $exists: false },
        },
        update: { $set: { bin, binResolution: 'exact' as const } },
      },
    }));
  if (ops.length) await db.collection<{ _id: string }>(COLLECTIONS.complaints).bulkWrite(ops, { ordered: false });
  return [...map.values()].flat();
}
