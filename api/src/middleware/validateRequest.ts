import type { HttpRequest } from '@azure/functions';
import type { ZodType, ZodTypeDef } from 'zod';
import { BadRequestError, ValidationError } from '../errors/errorTypes.js';

export async function validateBody<T>(request: HttpRequest, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new BadRequestError('Request body must be valid JSON');
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new ValidationError('Request body validation failed', r.error.flatten());
  return r.data;
}

export function validateQuery<T>(request: HttpRequest, schema: ZodType<T, ZodTypeDef, unknown>): T {
  const obj: Record<string, string> = {};
  request.query.forEach((v, k) => {
    obj[k] = v;
  });
  const r = schema.safeParse(obj);
  if (!r.success) throw new ValidationError('Query validation failed', r.error.flatten());
  return r.data;
}

export function validateParams<T>(request: HttpRequest, schema: ZodType<T, ZodTypeDef, unknown>): T {
  const r = schema.safeParse(request.params);
  if (!r.success) throw new ValidationError('Path parameter validation failed', r.error.flatten());
  return r.data;
}
