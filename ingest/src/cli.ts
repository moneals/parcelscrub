#!/usr/bin/env node
/**
 * parcelscrub ingest CLI — one image, three Container Apps Jobs:
 *   node dist/ingest/src/cli.js backfill <datasetId|all|reference>   (ingest-backfill, manual)
 *   node dist/ingest/src/cli.js delta [datasetId]                    (ingest-delta, hourly)
 *   node dist/ingest/src/cli.js nightly                              (ingest-nightly, 07:00 UTC)
 * Utilities: ensure-indexes · recompute [bin…] · sitemaps · datasets
 */
import { closeServices, getServices } from './services/registry.js';
import { runBackfill } from './jobs/backfill.js';
import { postProcess, runDelta } from './jobs/delta.js';
import { refreshLl97Covered, runNightly } from './jobs/nightly.js';
import { buildViolationCodes, loadCodeLabels } from './codes/build.js';
import { ensureIndexes } from './jobs/indexes.js';
import { markDirty } from './jobs/load.js';
import { migrationStatus, runMigrations } from './jobs/migrate.js';
import { parsePullArgs, runPull } from './jobs/pull.js';
import { buildSitemaps } from './sitemaps/build.js';
import { runScaleDown, scaleDownSettings } from './jobs/scaleDown.js';
import { DATASETS } from './registry/datasets.js';

const USAGE = `usage: cli <command>
  backfill <datasetId|all|reference>[,…]   bulk CSV load (sets watermark); comma list continues past failures
  delta [datasetId]                    SODA incremental + recompute + alerts + purge
  nightly                              reference refresh, sitemaps, reminders, retention
  migrate [status]                     apply pending schema migrations (collections/indexes, no data)
  ensure-indexes                       create collections/indexes (no data; idempotent)
  pull <datasetId> [--where soql] [--limit N]   small SODA pull (dev / spot checks; no watermark)
  recompute [bin ...]                  recompute dirty (or given) BINs
  sitemaps                             rebuild sitemap shards
  codes                                rebuild violation_codes from loaded violations
  ll97-list                            refresh the LL97 Covered Buildings List
  scale-down-when-idle                 return Cosmos to its normal tier once backfill + recompute are done
  datasets                             list the dataset registry`;

async function main(argv: string[]): Promise<number> {
  const [command, ...args] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log(USAGE);
    return command ? 0 : 1;
  }
  if (command === 'datasets') {
    for (const d of DATASETS) console.log(`${d.id}\t${d.schedule}\t${d.strategy}\t${d.name}`);
    return 0;
  }
  const s = getServices();
  const started = Date.now();
  try {
    switch (command) {
      case 'backfill':
        if (!args[0]) throw new Error('backfill requires <datasetId|all|reference>');
        await runBackfill(s, args[0]);
        break;
      case 'delta':
        await runDelta(s, args[0]);
        break;
      case 'nightly':
        await runNightly(s);
        break;
      case 'migrate':
        if (args[0] === 'status') {
          for (const m of await migrationStatus(s.db)) console.log(`${m.appliedAt ? 'applied ' + m.appliedAt : 'PENDING'}\t${m.id}\t${m.description}`);
        } else {
          await runMigrations(s.db, s.log);
        }
        break;
      case 'ensure-indexes':
        await ensureIndexes(s.db, s.log);
        break;
      case 'pull': {
        const { datasetId, opts } = parsePullArgs(args);
        await runPull(s, datasetId, opts);
        break;
      }
      case 'recompute':
        if (args.length) await markDirty(s.db, args, 'manual');
        await postProcess(s);
        break;
      case 'sitemaps':
        await buildSitemaps(s.db, s.blob, s.config.publicBaseUrl, s.log);
        break;
      case 'codes':
        await buildViolationCodes(s.db, s.log, await loadCodeLabels(s));
        break;
      case 'll97-list':
        await refreshLl97Covered(s);
        await postProcess(s);
        break;
      case 'scale-down-when-idle':
        await runScaleDown(s.db, s.log, scaleDownSettings());
        break;
      default:
        console.error(`unknown command '${command}'\n${USAGE}`);
        return 1;
    }
    s.log.info({ command, durationMs: Date.now() - started }, 'job finished');
    return 0;
  } catch (err) {
    s.log.error({ err, command }, 'job failed');
    return 1;
  } finally {
    await closeServices();
  }
}

main(process.argv.slice(2)).then((code) => process.exit(code));
