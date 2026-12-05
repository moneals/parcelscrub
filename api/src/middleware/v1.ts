import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getServices, type ServiceRegistry } from '../services/registry.js';
import { handleError } from '../errors/errorHandler.js';
import { meterRequest, type ApiCaller } from './apiKeyAuth.js';
import { withHandler } from './withHandler.js';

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
      const res = await fn(request, s, caller as ApiCaller, context);
      return { ...res, headers: { ...(caller?.rateLimitHeaders ?? {}), ...(res.headers as Record<string, string> | undefined) } };
    } catch (err) {
      return handleError(err, context, caller?.rateLimitHeaders);
    }
  });
}
