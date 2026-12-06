/**
 * `register-api-key <sha256> <last4> <channel> <tier> <email>`: stores a developer API key that was generated
 * elsewhere (infra/issue-api-key.ps1). Only the SHA-256 hash crosses into the job, so the key itself never appears
 * in arguments, logs or the database.
 */
import type { Db } from 'mongodb';
import type { Logger } from 'pino';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { DEV_API_TIERS } from '../../../shared/domain/pricing.js';
import type { ApiKey, ApiKeyChannel, DevApiTier } from '../../../shared/types/entities.js';

const CHANNELS: ApiKeyChannel[] = ['direct', 'apify', 'rapidapi'];

export function parseRegisterArgs(args: string[]): ApiKey {
  const [hash, last4, channel, tier, email] = args;
  if (!/^[a-f0-9]{64}$/.test(hash ?? '')) throw new Error('register-api-key: <sha256> must be 64 lowercase hex characters');
  if (!/^[A-Za-z0-9_-]{4}$/.test(last4 ?? '')) throw new Error('register-api-key: <last4> must be the key’s last 4 characters');
  if (!CHANNELS.includes(channel as ApiKeyChannel)) throw new Error(`register-api-key: <channel> must be one of ${CHANNELS.join(', ')}`);
  if (!(tier in DEV_API_TIERS)) throw new Error(`register-api-key: <tier> must be one of ${Object.keys(DEV_API_TIERS).join(', ')}`);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email ?? '')) throw new Error('register-api-key: <email> is not an email address');
  const def = DEV_API_TIERS[tier as DevApiTier];
  return {
    _id: hash,
    prefix: `ps_live_•••${last4}`,
    tier: def.tier,
    channel: channel as ApiKeyChannel,
    email: email!,
    quotaMonthly: def.quotaMonthly,
    ratePerMin: def.ratePerMin,
    status: 'active',
    createdAt: new Date().toISOString(),
  };
}

export async function registerApiKey(db: Db, log: Logger, args: string[]): Promise<void> {
  const key = parseRegisterArgs(args);
  const res = await db.collection<ApiKey>(COLLECTIONS.apiKeys).updateOne({ _id: key._id }, { $setOnInsert: key }, { upsert: true });
  log.info({ prefix: key.prefix, channel: key.channel, tier: key.tier, created: res.upsertedCount === 1 }, 'api key registered');
}
