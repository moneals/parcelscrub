import { Actor, log } from 'apify';
import { ApiError, createClient, lookup } from './lookup.js';

await Actor.init();

const input = (await Actor.getInput()) ?? {};
const queries = [...new Set((input.queries ?? []).map((q) => String(q).trim()).filter(Boolean))];
const opts = {
  includeViolations: input.includeViolations ?? true,
  openOnly: input.openOnly ?? false,
  includePermits: input.includePermits ?? false,
  maxRecordsPerList: Math.min(Math.max(Number(input.maxRecordsPerList) || 100, 1), 2000),
};

// Set as a secret environment variable on the actor (Apify Console → Source → Environment variables).
const apiKey = process.env.PARCELSCRUB_API_KEY;
if (!apiKey) await Actor.fail('PARCELSCRUB_API_KEY is not configured for this actor.');
if (!queries.length) await Actor.fail('Provide at least one address, BIN, BBL or violation number in "queries".');

const client = createClient({ apiKey });
let found = 0;
// Pricing is per default-dataset item, so only matched buildings go to the dataset; misses are free and listed in
// the key-value store record UNMATCHED.
const unmatched = [];
for (const query of queries) {
  try {
    const item = await lookup(client, query, opts);
    log.info(item.error ? `${query}: ${item.error}` : `${query} → BIN ${item.bin} (${item.address})`);
    if (item.error) {
      unmatched.push({ query, reason: item.error });
      continue;
    }
    await Actor.pushData(item);
    found++;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      await Actor.fail('The actor’s parcelscrub API key was rejected. Please report this to the actor maintainer.');
    }
    log.warning(`${query}: ${err.message}`);
    unmatched.push({ query, reason: err.message });
  }
}

if (unmatched.length) await Actor.setValue('UNMATCHED', unmatched);
log.info(`Done: ${found} of ${queries.length} queries matched a building${unmatched.length ? ' (unmatched queries: key-value store record UNMATCHED, not charged)' : ''}.`);
await Actor.exit();
