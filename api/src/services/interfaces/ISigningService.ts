export type VerifyResult =
  | { ok: true; payload: string; expiresAt: Date }
  | { ok: false; reason: 'invalid' | 'expired' };

/** HMAC-SHA256 signed, expiring tokens (report download links). */
export interface ISigningService {
  sign(payload: string, expiresAt: Date): string;
  verify(token: string, now?: Date): VerifyResult;
}
