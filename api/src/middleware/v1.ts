import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getServices, type ServiceRegistry } from '../services/registry.js';
import { handleError } from '../errors/errorHandler.js';
import { meterRequest, type ApiCaller } from './apiKeyAuth.js';
import { withHandler } from './withHandler.js';
import { retryTransient } from '../utils/transient.js';

/** Wrapper for /api/v1/* handlers: authenticate + meter, then attach X-RateLimit-* headers to every response. */
export function withV1(
  fn: (request: HttpRequest, s: ServiceRegistry, caller: ApiCaller, context: InvocationContext) => Promise<HttpResponseInit>,
  options: { meter?: boolean } = {},
) {
  return withHandler(async (request, context) => {
    const s = getServices();
    let caller: ApiCaller | null = null;
    try {
      caller = options.meter === false ? null : await meterRequest(request, s);
      // Retry only the read, not the metering, so a retried request is counted once.
      const res = await retryTransient(() => fn(request, s, caller as ApiCaller, context));
      return { ...res, headers: { ...(caller?.rateLimitHeaders ?? {}), ...(res.headers as Record<string, string> | undefined) } };
    } catch (err) {
      return handleError(err, context, caller?.rateLimitHeaders);
    }
  });
}
