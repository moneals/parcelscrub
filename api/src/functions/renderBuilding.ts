import { app } from '@azure/functions';
import type { InitialData } from '../../../shared/types/api.js';
import { renderBuildingParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { getBuildingResponse } from '../services/readModel.js';
import { breadcrumbLd, injectPage, loadTemplate } from '../services/renderer.js';
import { IMAGE_HEIGHT, IMAGE_WIDTH } from '../services/aerial.js';
import { withHandler } from '../middleware/withHandler.js';
import { originalPath, PUBLIC_CACHE } from '../utils/http.js';
import { notFoundHtml } from '../utils/notFoundHtml.js';

/**
 * Route 2 — GET /building/{bin}[/{slug}] (SWA rewrite → /api/render/building).
 * SSR-lite: meta + canonical + JSON-LD (Residence/Place + BreadcrumbList) + window.__INITIAL_DATA__.
 * Wrong/missing slug → 301 to canonical. Unknown BIN → 404 HTML with noindex.
 */
app.http('renderBuilding', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: 'render/building/{*path}',
  handler: withHandler(async (request) => {
    const s = getServices();
    const rest = originalPath(request, '/building/', request.params.path);
    const [bin, slug] = rest.split('/').filter(Boolean);
    const parsed = renderBuildingParamsSchema.safeParse({ bin, slug });
    const template = await loadTemplate(s.config.indexHtmlPath, s.config.templateBaseUrl, s.config.indexHtmlUrl);
    if (!parsed.success) return notFoundHtml(template, s.config.publicBaseUrl, `/building/${rest}`);

    const data = await getBuildingResponse(s.database, parsed.data.bin, s.config.googleMapsEmbedKey);
    if (!data) return notFoundHtml(template, s.config.publicBaseUrl, `/building/${rest}`);

    const b = data.building;
    if (parsed.data.slug !== b.slug) {
      return { status: 301, headers: { Location: b.canonicalPath, ...PUBLIC_CACHE } };
    }

    const base = s.config.publicBaseUrl;
    const sc = data.summary.scorecard;
    const description =
      `${b.addressLine}, ${b.cityLine} (BIN ${b.bin}): ${sc.dobOpen} open DOB violations, ` +
      `${sc.ecbUnresolved} unresolved ECB ($${sc.ecbUnpaidUsd.toLocaleString('en-US')} unpaid), ${sc.permitsOpen} open permits, ` +
      `${sc.hpdOpen} open HPD. ${data.summary.swo.active ? 'Active stop work order. ' : ''}Local Law status and due-diligence dossier.`;
    const initial: InitialData = { page: 'building', data };
    const imageUrl = `${base}/img/building/${b.bin}.jpg`;
    const html = injectPage(
      template,
      {
        title: `${b.addressLine}, ${b.borough} — Violations, Permits & Local Law Status | parcelscrub`,
        description,
        canonicalUrl: `${base}${b.canonicalPath}`,
        ogType: 'place',
        image: { url: imageUrl, width: IMAGE_WIDTH, height: IMAGE_HEIGHT, alt: `Aerial view of ${b.addressLine}, ${b.cityLine}` },
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': (b.unitsRes ?? 0) > 0 ? ['Residence', 'Place'] : 'Place',
            name: `${b.addressLine}, ${b.cityLine}`,
            image: imageUrl,
            identifier: [
              { '@type': 'PropertyValue', propertyID: 'NYC BIN', value: b.bin },
              { '@type': 'PropertyValue', propertyID: 'NYC BBL', value: b.bblDisplay },
            ],
            address: {
              '@type': 'PostalAddress',
              streetAddress: b.addressLine,
              addressLocality: b.borough === 'Manhattan' ? 'New York' : b.borough,
              addressRegion: 'NY',
              postalCode: b.cityLine.split(' ').pop(),
              addressCountry: 'US',
            },
            url: `${base}${b.canonicalPath}`,
          },
          breadcrumbLd(base, [
            { name: 'NYC Buildings', path: '/' },
            { name: b.borough, path: `/?q=${encodeURIComponent(b.borough)}` },
            { name: b.addressLine, path: b.canonicalPath },
          ]),
        ],
      },
      initial,
    );
    return {
      status: 200,
      body: request.method === 'HEAD' ? undefined : html,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...PUBLIC_CACHE },
    };
  }),
});
