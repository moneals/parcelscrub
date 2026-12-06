import type { HttpRequest } from '@azure/functions';

/**
 * Path the visitor actually requested. SWA rewrites (`/building/*` → `/api/render/building`) pass the
 * original URL in `x-ms-original-url`; direct calls fall back to the catch-all route parameter.
 */
export function originalPath(request: HttpRequest, prefix: '/building/' | '/issue/' | '/img/building/', catchAll?: string): string {
  const header = request.headers.get('x-ms-original-url');
  if (header) {
    try {
      const p = new URL(header, 'https://placeholder.local').pathname;
      if (p.startsWith(prefix)) return p.slice(prefix.length);
    } catch {
      /* fall through */
    }
  }
  return catchAll ?? '';
}

/**
 * Cloudflare keeps SSR pages a day (s-maxage, purged on deploy and on data changes); browsers revalidate every time,
 * because a cached page references hashed bundles that the next web deploy deletes (blank page).
 */
export const PUBLIC_CACHE = { 'Cache-Control': 'public, max-age=0, s-maxage=86400' } as const;
export const NO_STORE = { 'Cache-Control': 'no-store' } as const;
