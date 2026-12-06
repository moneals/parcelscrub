import type { HttpResponseInit } from '@azure/functions';
import { injectPage } from '../services/renderer.js';

/** 404 HTML shell with `noindex` — the SPA renders its NotFound page from __INITIAL_DATA__. */
export function notFoundHtml(template: string, base: string, path: string): HttpResponseInit {
  const html = injectPage(
    template,
    {
      title: 'Not found | parcelscrub',
      description: 'This NYC building or record could not be found.',
      canonicalUrl: `${base}${path}`,
      robots: 'noindex,follow',
    },
    { page: 'notFound', data: { path } },
  );
  return {
    status: 404,
    body: html,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=3600' },
  };
}
