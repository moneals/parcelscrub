/**
 * SSR-lite HTML renderer: loads the SWA-built index.html ONCE per instance and injects <title>, meta,
 * canonical, JSON-LD and window.__INITIAL_DATA__. All values are escaped; JSON is `</script>`-safe.
 *
 * Template resolution: SWA_INDEX_HTML_PATH (file) → `${PUBLIC_BASE_URL}/index.html` (fetched from the SWA
 * edge, so asset hashes always match the deployed build) → minimal built-in shell.
 */
import { readFile } from 'node:fs/promises';
import type { InitialData } from '../../../shared/types/api.js';

export interface SeoHead {
  title: string;
  description: string;
  canonicalUrl: string;
  robots?: 'index,follow' | 'noindex,follow' | 'noindex,nofollow';
  ogType?: 'website' | 'article' | 'place';
  jsonLd?: Array<Record<string, unknown>>;
  /** Absolute URL of a large preview image (og:image / summary_large_image). */
  image?: { url: string; width: number; height: number; alt: string };
}

const FALLBACK_TEMPLATE = `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>parcelscrub</title>
<!--ps:head-->
</head><body><div id="root"></div><!--ps:data--></body></html>`;

let templatePromise: Promise<string> | null = null;

/**
 * @param indexHtmlUrl Development only (`SWA_INDEX_HTML_URL`, e.g. http://localhost:5173/index.html): fetch the
 * template from the Vite dev server on every render so SSR pages load `/@vite/client` + `/src/main.tsx` (HMR)
 * instead of hashed `/assets/*` that only exist in `web/dist`. Falls back to the cached sources on failure.
 */
export async function loadTemplate(indexHtmlPath: string | undefined, publicBaseUrl: string, indexHtmlUrl?: string): Promise<string> {
  if (indexHtmlUrl) {
    try {
      const res = await fetch(indexHtmlUrl, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const html = await res.text();
        if (html.includes('<!--ps:head-->')) return html;
      }
    } catch {
      /* dev server not running — use the built template */
    }
  }
  return loadCachedTemplate(indexHtmlPath, publicBaseUrl);
}

function loadCachedTemplate(indexHtmlPath: string | undefined, publicBaseUrl: string): Promise<string> {
  templatePromise ??= (async () => {
    if (indexHtmlPath) {
      try {
        return await readFile(indexHtmlPath, 'utf8');
      } catch {
        /* try next source */
      }
    }
    try {
      // Follows the SWA default-domain redirect to www (through Cloudflare); a real UA keeps Browser Integrity Check happy.
      const res = await fetch(`${publicBaseUrl}/index.html`, {
        headers: { 'user-agent': 'parcelscrub-renderer/1.0 (+https://www.parcelscrub.com)', accept: 'text/html' },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const html = await res.text();
        if (html.includes('<!--ps:head-->')) return html;
      }
    } catch {
      /* fall back */
    }
    return FALLBACK_TEMPLATE;
  })().catch(() => FALLBACK_TEMPLATE);
  return templatePromise;
}

/** Reset the cached template (tests). */
export function resetTemplateCache(): void {
  templatePromise = null;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON safe to embed inside <script>: escapes `<`, `>`, `&`, U+2028/2029. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildHead(seo: SeoHead): string {
  const t = escapeHtml(seo.title);
  const d = escapeHtml(seo.description);
  const c = escapeHtml(seo.canonicalUrl);
  const tags = [
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    `<meta name="robots" content="${seo.robots ?? 'index,follow'}" />`,
    `<link rel="canonical" href="${c}" />`,
    `<meta property="og:type" content="${seo.ogType ?? 'website'}" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${c}" />`,
    `<meta property="og:site_name" content="parcelscrub" />`,
    ...(seo.image
      ? [
          `<meta property="og:image" content="${escapeHtml(seo.image.url)}" />`,
          `<meta property="og:image:width" content="${seo.image.width}" />`,
          `<meta property="og:image:height" content="${seo.image.height}" />`,
          `<meta property="og:image:alt" content="${escapeHtml(seo.image.alt)}" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
        ]
      : [`<meta name="twitter:card" content="summary" />`]),
    ...(seo.jsonLd ?? []).map((ld) => `<script type="application/ld+json">${safeJson(ld)}</script>`),
  ];
  return tags.join('\n    ');
}

export function injectPage(template: string, seo: SeoHead, initialData: InitialData): string {
  const head = buildHead(seo);
  const data = `<script>window.__INITIAL_DATA__=${safeJson(initialData)};</script>`;
  let html = template.replace(/<title>[\s\S]*?<\/title>\s*/i, '');
  html = html.includes('<!--ps:head-->') ? html.replace('<!--ps:head-->', head) : html.replace('</head>', `${head}\n</head>`);
  html = html.includes('<!--ps:data-->') ? html.replace('<!--ps:data-->', data) : html.replace('</body>', `${data}\n</body>`);
  return html;
}

export function breadcrumbLd(base: string, items: Array<{ name: string; path: string }>): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: `${base}${it.path}`,
    })),
  };
}
