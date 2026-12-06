import type { HttpResponseInit, InvocationContext } from '@azure/functions';
import { ZodError } from 'zod';
import type { ErrorResponse } from '../../../shared/types/api.js';
import { AppError } from './errorTypes.js';
import { getLogger } from '../utils/logger.js';
import { isTransientDbError } from '../utils/transient.js';

const log = getLogger('error');

/** Maps any thrown value to the standardized `{ error: { code, message, details } }` response. */
export function handleError(error: unknown, context: InvocationContext, extraHeaders?: Record<string, string>): HttpResponseInit {
  if (error instanceof AppError) {
    const body: ErrorResponse = { error: { code: error.code, message: error.message, details: error.details } };
    return { status: error.status, jsonBody: body, headers: { ...extraHeaders, ...error.headers } };
  }
  if (error instanceof ZodError) {
    const body: ErrorResponse = {
      error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: error.flatten() },
    };
    return { status: 422, jsonBody: body, headers: extraHeaders };
  }
  const message = error instanceof Error ? error.message : String(error);
  // context.error → Error-severity trace in Application Insights (pino lines arrive as Information).
  if (isTransientDbError(error)) {
    context.warn(`transient database error after retries in ${context.functionName}: ${message}`);
    log.warn({ err: error, fn: context.functionName, invocationId: context.invocationId }, 'database temporarily unavailable');
    const body: ErrorResponse = { error: { code: 'SERVICE_UNAVAILABLE', message: 'The database is temporarily unavailable. Please retry shortly.' } };
    return { status: 503, jsonBody: body, headers: { ...extraHeaders, 'Retry-After': '10', 'Cache-Control': 'no-store' } };
  }
  context.error(`unhandled error in ${context.functionName}: ${error instanceof Error ? (error.stack ?? message) : message}`);
  log.error({ err: error, fn: context.functionName, invocationId: context.invocationId }, 'unhandled error');
  const body: ErrorResponse = { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } };
  return { status: 500, jsonBody: body, headers: { ...extraHeaders, 'Cache-Control': 'no-store' } };
}
