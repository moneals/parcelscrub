const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const num = new Intl.NumberFormat('en-US');

export const formatUsd = (n: number) => usd0.format(n);
export const formatUsdCents = (n: number) => usd2.format(n);
export const formatNumber = (n: number) => num.format(n);

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** `2026-12-04T11:00:00Z` → `2026-12-04 06:00 ET` */
export function formatAsOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')} ET`;
}

/** Display-only mask for API keys: `ps_live_8c1d…9f2c` → `ps_live_•••9f2c`. */
export function maskApiKey(key: string): string {
  const m = /^(ps_(?:live|test)_)/.exec(key);
  const prefix = m ? m[1] : '';
  return `${prefix}•••${key.slice(-4)}`;
}
