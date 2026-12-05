/**
 * Builds `violation_codes` from the violations themselves: per (agency, code) the most common description becomes the
 * title, imposed penalties are averaged, and agency-specific plain-English text / cure steps come from `codeContent`.
 * Runs nightly (and via `cli codes`); unchanged codes are not rewritten.
 */
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { codeKey } from '../../../shared/domain/slug.js';
import type { ViolationCode, ViolationSource } from '../../../shared/types/entities.js';
import { codeContent, type CodeStats } from './content.js';
import { contentHash, withWriteRetry } from '../jobs/load.js';
import { fetchCodeLabels, labelKey, type CodeLabels } from './labels.js';
import type { IngestServices } from '../services/registry.js';

/** Official code labels from Socrata; on failure codes fall back to the most common recorded description. */
export async function loadCodeLabels(s: IngestServices): Promise<CodeLabels> {
  try {
    return await fetchCodeLabels(s.config.socrataDomain, s.config.socrataAppToken);
  } catch (err) {
    s.log.warn({ err }, 'code labels unavailable — using recorded descriptions');
    return new Map();
  }
}

interface Agg {
  _id: { s: ViolationSource; c: string };
  description: string;
  n: number;
  pen: number | null;
  cls: string | null;
}

export async function aggregateCodeStats(db: Db): Promise<CodeStats[]> {
  const rows = await db
    .collection(COLLECTIONS.violations)
    .aggregate<Agg>(
      [
        { $match: { code: { $exists: true, $nin: ['', null] } } },
        {
          $group: {
            _id: { s: '$source', c: '$code', d: '$description' },
            n: { $sum: 1 },
            pen: { $avg: { $cond: [{ $gt: ['$penaltyUsd', 0] }, '$penaltyUsd', null] } },
            cls: { $max: '$class' },
          },
        },
        { $sort: { n: -1 } },
        {
          $group: {
            _id: { s: '$_id.s', c: '$_id.c' },
            description: { $first: '$_id.d' },
            n: { $sum: '$n' },
            pen: { $avg: '$pen' },
            cls: { $first: '$cls' },
          },
        },
      ],
      { allowDiskUse: true },
    )
    .toArray();
  return rows.map((r) => ({
    source: r._id.s,
    code: String(r._id.c).trim(),
    description: r.description ?? '',
    recordCount: r.n,
    avgPenaltyUsd: r.pen ?? undefined,
    hpdClass: r._id.s === 'hpd' && r.cls && /^[ABC]$/i.test(r.cls) ? r.cls : undefined,
  }));
}

export function toViolationCode(stats: CodeStats): ViolationCode {
  return { _id: codeKey(stats.source, stats.code), source: stats.source, code: stats.code, recordCount: stats.recordCount, ...codeContent(stats) };
}

export async function buildViolationCodes(db: Db, log: Logger, labels: CodeLabels = new Map()): Promise<{ codes: number; written: number }> {
  const codes = (await aggregateCodeStats(db))
    .filter((s) => s.code)
    .map((s) => toViolationCode({ ...s, label: labels.get(labelKey(s.source, s.code)) }));
  const col = db.collection<ViolationCode & { _h?: string }>(COLLECTIONS.violationCodes);
  const stored = new Map((await col.find({}, { projection: { _h: 1 } }).toArray()).map((d) => [d._id, d._h]));
  const now = new Date().toISOString();
  const ops = codes.flatMap((c) => {
    const { _id, ...doc } = c;
    const h = contentHash(doc as unknown as Record<string, unknown>);
    return stored.get(_id) === h ? [] : [{ updateOne: { filter: { _id }, update: { $set: { ...doc, _h: h, updatedAt: now } }, upsert: true } }];
  });
  for (let i = 0; i < ops.length; i += 1000) {
    const batch = ops.slice(i, i + 1000);
    await withWriteRetry(() => col.bulkWrite(batch, { ordered: false }));
  }
  log.info({ codes: codes.length, written: ops.length }, 'violation codes built');
  return { codes: codes.length, written: ops.length };
}
