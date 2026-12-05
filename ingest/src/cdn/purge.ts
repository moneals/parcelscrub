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

export class CloudflarePurger implements ICdnPurger {
  constructor(
    private readonly token: string,
    private readonly zoneId: string,
    private readonly log: Logger,
  ) {}

  async purgeUrls(urls: string[]): Promise<number> {
    let purged = 0;
    for (const batch of chunk([...new Set(urls)], CLOUDFLARE_BATCH)) {
      try {
        const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${this.zoneId}/purge_cache`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: batch }),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) purged += batch.length;
        else this.log.warn({ status: res.status }, 'cloudflare purge failed');
      } catch (err) {
        this.log.warn({ err }, 'cloudflare purge error');
      }
    }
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
