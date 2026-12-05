/**
 * Ensure collections + indexes from the shared data model (shared/db/collections.ts).
 * Idempotent; creates NO documents (no seed data). Versioned migrations live in `../migrations/` (`cli migrate`).
 */
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { applyCollections, applyIndexes } from '../migrations/index.js';

export async function ensureIndexes(db: Db, log: Logger): Promise<number> {
  await applyCollections(db, log);
  return applyIndexes(db, log);
}
