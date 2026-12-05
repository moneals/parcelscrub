/**
 * Developer API authentication + metering.
 * - Direct keys: `X-API-Key: ps_live_…` (or `Authorization: Bearer …`) → api_keys[sha256(key)].
 * - RapidAPI: `X-RapidAPI-Proxy-Secret` must equal RAPIDAPI_PROXY_SECRET; identity = `X-RapidAPI-User`;
 *   RapidAPI enforces plan quotas, we still meter usage (Scale-tier limits apply as a safety ceiling).
 * Monthly quota + per-minute throttle via atomic `$inc` in api_usage. Returns X-RateLimit-* headers.
 */
import type { HttpRequest } from '@azure/functions';
import { timingSafeEqual } from 'node:crypto';
import type { ApiKey } from '../../../shared/types/entities.js';
import { DEV_API_TIERS } from '../../../shared/domain/pricing.js';
import type { ServiceRegistry } from '../services/registry.js';
import { RateLimitError, UnauthorizedError } from '../errors/errorTypes.js';
import { minuteKey, sha256, yyyymm } from '../utils/ids.js';

export interface ApiCaller {
  keyHash: string;
  key: Pick<ApiKey, 'tier' | 'channel' | 'quotaMonthly' | 'ratePerMin'>;
  rateLimitHeaders: Record<string, string>;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function nextMonthStart(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

export async function identifyCaller(request: HttpRequest, s: ServiceRegistry): Promise<Omit<ApiCaller, 'rateLimitHeaders'>> {
  const proxySecret = request.headers.get('x-rapidapi-proxy-secret');
  if (proxySecret && s.config.rapidApiProxySecret && safeEqual(proxySecret, s.config.rapidApiProxySecret)) {
    const user = request.headers.get('x-rapidapi-user') ?? 'anonymous';
    const scale = DEV_API_TIERS.scale;
    return {
      keyHash: sha256(`rapidapi:${user}`),
      key: { tier: 'scale', channel: 'rapidapi', quotaMonthly: scale.quotaMonthly, ratePerMin: scale.ratePerMin },
    };
  }
  const auth = request.headers.get('authorization');
  const raw = request.headers.get('x-api-key') ?? (auth?.startsWith('Bearer ') ? auth.slice(7) : null);
  if (!raw || !/^ps_(live|test)_[A-Za-z0-9_-]{10,}$/.test(raw)) throw new UnauthorizedError();
  const keyHash = sha256(raw);
  const key = await s.database.getApiKey(keyHash);
  if (!key || key.status !== 'active') throw new UnauthorizedError('API key is invalid or inactive');
  return { keyHash, key };
}

/** Authenticates and counts one request; throws 401/429. */
export async function meterRequest(request: HttpRequest, s: ServiceRegistry): Promise<ApiCaller> {
  const caller = await identifyCaller(request, s);
  const now = new Date();
  const counts = await s.database.incrementUsage(caller.keyHash, yyyymm(now), minuteKey(now));
  const reset = nextMonthStart(now);
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(caller.key.quotaMonthly),
    'X-RateLimit-Remaining': String(Math.max(0, caller.key.quotaMonthly - counts.monthly)),
    'X-RateLimit-Reset': String(Math.floor(reset.getTime() / 1000)),
    'X-RateLimit-Limit-Minute': String(caller.key.ratePerMin),
    'X-RateLimit-Remaining-Minute': String(Math.max(0, caller.key.ratePerMin - counts.minute)),
  };
  if (counts.minute > caller.key.ratePerMin) {
    throw new RateLimitError(`Rate limit of ${caller.key.ratePerMin}/min exceeded`, { ...headers, 'Retry-After': '60' });
  }
  if (counts.monthly > caller.key.quotaMonthly) {
    throw new RateLimitError(`Monthly quota of ${caller.key.quotaMonthly} requests exceeded`, headers);
  }
  return { ...caller, rateLimitHeaders: headers };
}

export function v1Meta(requestId: string): { asOf: string; source: 'NYC Open Data'; requestId: string } {
  return { asOf: new Date().toISOString(), source: 'NYC Open Data', requestId };
}
