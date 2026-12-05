import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ISigningService, VerifyResult } from './interfaces/ISigningService.js';

/**
 * Token format: base64url(payload) "." exp(unix seconds) "." base64url(HMAC-SHA256(payload|exp)).
 * Used for report downloads: payload = reportId.
 */
export class HmacSigningService implements ISigningService {
  constructor(private readonly key: string) {
    if (key.length < 16) throw new Error('REPORT_SIGNING_KEY must be at least 16 characters');
  }

  private mac(payload: string, exp: number): string {
    return createHmac('sha256', this.key).update(`${payload}|${exp}`).digest('base64url');
  }

  sign(payload: string, expiresAt: Date): string {
    const exp = Math.floor(expiresAt.getTime() / 1000);
    return `${Buffer.from(payload).toString('base64url')}.${exp}.${this.mac(payload, exp)}`;
  }

  verify(token: string, now = new Date()): VerifyResult {
    const parts = token.split('.');
    if (parts.length !== 3) return { ok: false, reason: 'invalid' };
    const [p64, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!Number.isInteger(exp)) return { ok: false, reason: 'invalid' };
    let payload: string;
    try {
      payload = Buffer.from(p64, 'base64url').toString('utf8');
    } catch {
      return { ok: false, reason: 'invalid' };
    }
    const expected = Buffer.from(this.mac(payload, exp));
    const actual = Buffer.from(sig);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: 'invalid' };
    if (exp * 1000 < now.getTime()) return { ok: false, reason: 'expired' };
    return { ok: true, payload, expiresAt: new Date(exp * 1000) };
  }
}
