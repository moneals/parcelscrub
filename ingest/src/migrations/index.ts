/**
 * Versioned schema migrations for Cosmos DB for MongoDB vCore (dev: mongo:7).
 * Each migration is applied once and recorded in `schema_migrations` (`_id` = migration id).
 * Migrations change SCHEMA ONLY (collections, indexes, validators) — they never insert seed / demo data.
 * Real data comes exclusively from the Socrata ingestion jobs.
 *
 * Adding a migration: append `{ id: 'NNNN_description', up }` below. Index changes normally only need an
 * edit to `shared/db/collections.ts` INDEXES plus a new migration that calls `applyIndexes` (idempotent).
 */
import type { Db, IndexSpecification } from 'mongodb';
import type { Logger } from 'pino';
import { COLLECTIONS, INDEXES, type CollectionName } from '../../../shared/db/collections.js';

export interface Migration {
  id: string;
  description: string;
  up: (db: Db, log: Logger) => Promise<void>;
}

/** Create every collection declared in COLLECTIONS (no documents). */
export async function applyCollections(db: Db, log: Logger, names: readonly CollectionName[] = Object.values(COLLECTIONS)): Promise<number> {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  let created = 0;
  for (const name of names) {
    if (existing.has(name)) continue;
    await db.createCollection(name);
    created++;
  }
  log.info({ created, total: names.length }, 'collections ensured');
  return created;
}

/** Create every index declared in INDEXES (idempotent — createIndex is a no-op when the spec matches). */
export async function applyIndexes(db: Db, log: Logger): Promise<number> {
  for (const spec of INDEXES) {
    await db.collection(spec.collection).createIndex(spec.key as IndexSpecification, {
      name: spec.name,
      ...(spec.unique ? { unique: true } : {}),
      ...(spec.expireAfterSeconds !== undefined ? { expireAfterSeconds: spec.expireAfterSeconds } : {}),
    });
  }
  log.info({ indexes: INDEXES.length }, 'indexes ensured');
  return INDEXES.length;
}

export const MIGRATIONS: Migration[] = [
  {
    id: '0001_initial_schema',
    description: 'Create all collections and indexes from shared/db/collections.ts (incl. TTL + unique indexes)',
    up: async (db, log) => {
      await applyCollections(db, log);
      await applyIndexes(db, log);
    },
  },
];
