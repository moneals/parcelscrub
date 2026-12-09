import type { HttpHandler, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { getLogger } from '../utils/logger.js';
import { retryTransient } from '../utils/transient.js';

const log = getLogger('http');
const SLOW_MS = 5000;

/**
 * Shared handler wrapper: request logging (5xx and slow requests only) + standardized error mapping.
 * Every function in src/functions uses it, so handlers contain only business logic.
 * GET/HEAD handlers are idempotent, so transient database errors (failover, tier change) are retried with backoff.
 */
export function withHandler(
  fn: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>,
): HttpHandler {
  return async (request, context) => {
    const started = Date.now();
    let response: HttpResponseInit;
    try {
      response = request.method === 'GET' || request.method === 'HEAD' ? await retryTransient(() => fn(request, context)) : await fn(request, context);
    } catch (err) {
      response = handleError(err, context);
    }
    const status = response.status ?? 200;
    const durationMs = Date.now() - started;
    // Every request is already recorded in Application Insights requests; only log the ones worth a look.
    log[status >= 500 || durationMs > SLOW_MS ? 'warn' : 'debug'](
      { method: request.method, path: new URL(request.url).pathname, status, durationMs, fn: context.functionName },
      `${request.method} ${new URL(request.url).pathname} ${status}`,
    );
    return response;
  };
}
