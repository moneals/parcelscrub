/**
 * Migration runner: `cli migrate` applies pending migrations in order; `cli migrate status` lists them.
 * Applied ids are recorded in `schema_migrations` (bookkeeping only — no seed data).
 */
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { MIGRATIONS } from '../migrations/index.js';

interface MigrationRecord {
  _id: string;
  description: string;
  appliedAt: string;
  durationMs: number;
}

export async function migrationStatus(db: Db): Promise<{ id: string; description: string; appliedAt?: string }[]> {
  const applied = new Map(
    (await db.collection<MigrationRecord>(COLLECTIONS.schemaMigrations).find().toArray()).map((r) => [r._id, r.appliedAt]),
  );
  return MIGRATIONS.map((m) => ({ id: m.id, description: m.description, appliedAt: applied.get(m.id) }));
}

export async function runMigrations(db: Db, log: Logger): Promise<number> {
  const records = db.collection<MigrationRecord>(COLLECTIONS.schemaMigrations);
  const applied = new Set((await records.find({}, { projection: { _id: 1 } }).toArray()).map((r) => r._id));
  let count = 0;
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    const started = Date.now();
    log.info({ migration: m.id }, 'applying migration');
    await m.up(db, log.child({ migration: m.id }));
    await records.insertOne({ _id: m.id, description: m.description, appliedAt: new Date().toISOString(), durationMs: Date.now() - started });
    count++;
  }
  log.info({ applied: count, total: MIGRATIONS.length }, count ? 'migrations applied' : 'schema up to date');
  return count;
}
