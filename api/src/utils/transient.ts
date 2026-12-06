/**
 * Transient database failures: connection resets, failovers and the multi-minute unavailability during a Cosmos
 * vCore tier change. Reads that hit one of these are safe to retry; if retries run out the caller gets a 503.
 */
const TRANSIENT_NAMES = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoServerSelectionError',
  'MongoTopologyClosedError',
  'MongoPoolClearedError',
]);
// HostNotFound, HostUnreachable, NetworkTimeout, ShutdownInProgress, PrimarySteppedDown, ExceededTimeLimit,
// SocketException, NotWritablePrimary, InterruptedAtShutdown, InterruptedDueToReplStateChange, NotPrimaryNoSecondaryOk,
// NotPrimaryOrSecondary
const TRANSIENT_CODES = new Set([6, 7, 89, 91, 189, 262, 9001, 10107, 11600, 11602, 13435, 13436]);
const TRANSIENT_MESSAGE = /unexpected internal error|ECONNRESET|ECONNREFUSED|EPIPE|socket hang up|connection .* (closed|timed out)|timed out/i;

export function isTransientDbError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: unknown; message?: string; hasErrorLabel?: (l: string) => boolean };
  if (e.name && TRANSIENT_NAMES.has(e.name)) return true;
  if (typeof e.hasErrorLabel === 'function' && (e.hasErrorLabel('RetryableReadError') || e.hasErrorLabel('ResetPool'))) return true;
  if (typeof e.code === 'number' && TRANSIENT_CODES.has(e.code)) return true;
  return Boolean(e.name?.startsWith('Mongo') && e.message && TRANSIENT_MESSAGE.test(e.message));
}

export const RETRY_DELAYS_MS = [400, 1500] as const;

/** Runs `fn`, retrying transient database errors with backoff. Only for idempotent work (reads). */
export async function retryTransient<T>(fn: () => Promise<T>, delays: readonly number[] = RETRY_DELAYS_MS): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= delays.length || !isTransientDbError(err)) throw err;
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
}
