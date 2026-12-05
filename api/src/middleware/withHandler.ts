import type { HttpHandler, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { getLogger } from '../utils/logger.js';

const log = getLogger('http');

/**
 * Shared handler wrapper: request logging (method, path, status, duration) + standardized error mapping.
 * Every function in src/functions uses it, so handlers contain only business logic.
 */
export function withHandler(
  fn: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>,
): HttpHandler {
  return async (request, context) => {
    const started = Date.now();
    let response: HttpResponseInit;
    try {
      response = await fn(request, context);
    } catch (err) {
      response = handleError(err, context);
    }
    const status = response.status ?? 200;
    log.info(
      { method: request.method, path: new URL(request.url).pathname, status, durationMs: Date.now() - started, fn: context.functionName },
      `${request.method} ${new URL(request.url).pathname} ${status}`,
    );
    return response;
  };
}
