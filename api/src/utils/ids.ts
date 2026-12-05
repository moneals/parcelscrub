import { createHash, randomBytes } from 'node:crypto';
import { ulid } from 'ulid';

export const newId = (): string => ulid();

/** URL-safe random token (confirm / unsubscribe links). */
export const randomToken = (bytes = 24): string => randomBytes(bytes).toString('base64url');

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Human-facing order number: PS-2026-118204. */
export function orderNumber(sessionId: string, date = new Date()): string {
  const n = parseInt(sha256(sessionId).slice(0, 8), 16) % 1_000_000;
  return `PS-${date.getUTCFullYear()}-${String(n).padStart(6, '0')}`;
}

/** New developer API key (shown once, stored as sha256). */
export function newApiKey(): string {
  return `ps_live_${randomBytes(24).toString('base64url')}`;
}

export const yyyymm = (d = new Date()): string => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

export const minuteKey = (d = new Date()): string => d.toISOString().slice(0, 16).replace(/[-:T]/g, '');
