/** Cloudflare purge-by-URL after deltas (free plan: ≤ 30 URLs per call). Enhancement — never throws. */
import type { Logger } from 'pino';

export interface ICdnPurger {
  purgeUrls(urls: string[]): Promise<number>;
}

export const CLOUDFLARE_BATCH = 30;

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Purge by URL up to this many URLs per run; beyond it one purge-everything is cheaper and stays within Cloudflare's
 * API rate limits (a post-backfill recompute can touch ~1M buildings = ~2M URLs = ~70k purge calls).
 */
export const PURGE_EVERYTHING_THRESHOLD = 3_000;

export class CloudflarePurger implements ICdnPurger {
  private purgedThisRun = 0;
  private purgedEverything = false;

  constructor(
    private readonly token: string,
    private readonly zoneId: string,
    private readonly log: Logger,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async purge(body: Record<string, unknown>): Promise<boolean> {
    try {
      const res = await this.fetchImpl(`https://api.cloudflare.com/client/v4/zones/${this.zoneId}/purge_cache`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) this.log.warn({ status: res.status }, 'cloudflare purge failed');
      return res.ok;
    } catch (err) {
      this.log.warn({ err }, 'cloudflare purge error');
      return false;
    }
  }

  async purgeUrls(urls: string[]): Promise<number> {
    if (this.purgedEverything) return 0;
    const unique = [...new Set(urls)];
    if (this.purgedThisRun + unique.length > PURGE_EVERYTHING_THRESHOLD) {
      this.purgedEverything = await this.purge({ purge_everything: true });
      if (this.purgedEverything) {
        this.log.info({ urlsSoFar: this.purgedThisRun + unique.length }, 'cloudflare: large change set — purged everything');
        return unique.length;
      }
    }
    let purged = 0;
    for (const batch of chunk(unique, CLOUDFLARE_BATCH)) {
      if (await this.purge({ files: batch })) purged += batch.length;
    }
    this.purgedThisRun += unique.length;
    return purged;
  }
}

export class NoopPurger implements ICdnPurger {
  constructor(private readonly log: Logger) {}
  async purgeUrls(urls: string[]): Promise<number> {
    this.log.debug({ count: urls.length }, 'cloudflare not configured — skip purge');
    return 0;
  }
}

export function buildingUrls(base: string, bin: string, slug?: string): string[] {
  return slug ? [`${base}/building/${bin}`, `${base}/building/${bin}/${slug}`] : [`${base}/building/${bin}`];
}
