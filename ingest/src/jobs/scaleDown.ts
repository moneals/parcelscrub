/**
 * `ingest-scaler` (cron every 30 min): returns a temporarily upgraded Cosmos vCore cluster to its normal tier once
 * the backfill is finished — no ingest execution is running and the recompute backlog (`dirty_bins`) has drained.
 * A tier change makes the cluster unreachable for a few minutes (observed ~3 min), so it only happens inside a
 * low-traffic UTC window and never while a job is writing. Acts only when the live tier equals SCALE_DOWN_FROM_TIER,
 * so a deliberately chosen tier is never touched.
 */
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { azureCredential } from '../services/providers.js';

const ARM = 'https://management.azure.com';
const CLUSTER_API = '2025-09-01';
const JOBS_API = '2025-01-01';
const ACTIVE_EXECUTION = new Set(['Running', 'Processing']);

export interface ScaleDownSettings {
  clusterId: string;
  /** Ingest jobs whose running executions block the scale-down (a tier change drops connections for minutes). */
  jobIds: string[];
  fromTier: string;
  toTier: string;
  maxDirty: number;
  /** UTC hours [start, end) in which the change may happen (low traffic; the API is briefly unavailable). */
  windowUtc: [number, number];
}

export interface ScaleDownState {
  tier: string;
  provisioningState: string;
  activeJobs: number;
  dirtyBins: number;
  hourUtc: number;
}

export type ArmFetch = (method: 'GET' | 'PATCH', path: string, body?: unknown) => Promise<unknown>;

const JOB_ID = /^\/subscriptions\/[^/]+\/resourceGroups\/[^/]+\/providers\/Microsoft\.App\/jobs\/[^/]+$/i;

export function scaleDownSettings(env: NodeJS.ProcessEnv = process.env): ScaleDownSettings {
  const clusterId = env.COSMOS_CLUSTER_ID ?? '';
  const jobIds = (env.SCALE_DOWN_WATCH_JOB_IDS || env.BACKFILL_JOB_ID || '').split(',').map((j) => j.trim()).filter(Boolean);
  if (!/^\/subscriptions\/[^/]+\/resourceGroups\/[^/]+\/providers\/Microsoft\.DocumentDB\/mongoClusters\/[^/]+$/i.test(clusterId))
    throw new Error('COSMOS_CLUSTER_ID must be a mongoClusters resource ID');
  if (!jobIds.length || !jobIds.every((j) => JOB_ID.test(j)))
    throw new Error('SCALE_DOWN_WATCH_JOB_IDS must be a comma list of Microsoft.App/jobs resource IDs');
  const [start, end] = (env.SCALE_DOWN_WINDOW_UTC || '9-11').split('-').map(Number);
  return {
    clusterId,
    jobIds,
    fromTier: env.SCALE_DOWN_FROM_TIER || 'M25',
    toTier: env.SCALE_DOWN_TO_TIER || 'M20',
    maxDirty: Number(env.SCALE_DOWN_MAX_DIRTY_BINS) || 10_000,
    windowUtc: [start ?? 9, end ?? 11],
  };
}

/** Pure decision: the reason to wait, or null when the cluster should scale down now. */
export function scaleDownBlocker(s: ScaleDownSettings, st: ScaleDownState): string | null {
  if (st.tier !== s.fromTier) return `tier is ${st.tier}, not ${s.fromTier}`;
  if (st.provisioningState !== 'Succeeded') return `cluster is ${st.provisioningState}`;
  if (st.hourUtc < s.windowUtc[0] || st.hourUtc >= s.windowUtc[1]) return `outside the ${s.windowUtc.join('-')} UTC window`;
  if (st.activeJobs > 0) return `${st.activeJobs} ingest execution(s) running`;
  if (st.dirtyBins > s.maxDirty) return `${st.dirtyBins} dirty BINs (> ${s.maxDirty})`;
  return null;
}

export function managementFetch(): ArmFetch {
  return async (method, path, body) => {
    const token = await azureCredential().getToken(`${ARM}/.default`);
    if (!token) throw new Error('Failed to acquire an Azure Resource Manager token');
    const res = await fetch(`${ARM}${path}`, {
      method,
      headers: { authorization: `Bearer ${token.token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} → ${res.status}: ${(await res.text()).slice(0, 500)}`);
    return res.status === 202 || res.status === 204 ? null : res.json();
  };
}

interface Cluster {
  location: string;
  properties: { provisioningState?: string; compute?: { tier?: string } };
}

async function activeExecutions(arm: ArmFetch, jobId: string): Promise<number> {
  let active = 0;
  let next: string | undefined = `${jobId}/executions?api-version=${JOBS_API}`;
  while (next) {
    const page = (await arm('GET', next)) as { value?: { properties?: { status?: string } }[]; nextLink?: string };
    active += (page.value ?? []).filter((e) => ACTIVE_EXECUTION.has(e.properties?.status ?? '')).length;
    next = page.nextLink ? page.nextLink.replace(ARM, '') : undefined;
  }
  return active;
}

export async function runScaleDown(
  db: Db,
  log: Logger,
  s: ScaleDownSettings,
  arm: ArmFetch = managementFetch(),
  now = new Date(),
): Promise<boolean> {
  const cluster = (await arm('GET', `${s.clusterId}?api-version=${CLUSTER_API}`)) as Cluster;
  const state: ScaleDownState = {
    tier: cluster.properties.compute?.tier ?? 'unknown',
    provisioningState: cluster.properties.provisioningState ?? 'unknown',
    activeJobs: 0,
    dirtyBins: 0,
    hourUtc: now.getUTCHours(),
  };
  // Cheap exit for the normal case (already back at the target tier, or outside the window): no further calls.
  let blocker = scaleDownBlocker(s, state);
  if (!blocker) {
    for (const jobId of s.jobIds) state.activeJobs += await activeExecutions(arm, jobId);
    state.dirtyBins = await db.collection(COLLECTIONS.dirtyBins).countDocuments({}, { limit: s.maxDirty + 1 });
    blocker = scaleDownBlocker(s, state);
  }
  if (blocker) {
    log.info({ ...state, wait: blocker }, 'scale-down: not yet');
    return false;
  }
  await arm('PATCH', `${s.clusterId}?api-version=${CLUSTER_API}`, {
    location: cluster.location,
    properties: { compute: { tier: s.toTier } },
  });
  log.warn({ ...state, toTier: s.toTier }, 'scale-down: requested cluster tier change');
  return true;
}
