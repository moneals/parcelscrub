import { app } from '@azure/functions';
import { sitemapParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { withHandler } from '../middleware/withHandler.js';
import { NotFoundError } from '../errors/errorTypes.js';

/**
 * Route 4 — GET /sitemap.xml, /sitemaps/{name}.xml.gz (SWA rewrite → /api/sitemaps/{name}).
 * Streams the index + 50k-URL gzip shards written to Blob `sitemaps/` by the nightly ingest job.
 */
app.http('sitemaps', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'sitemaps/{*name}',
  handler: withHandler(async (request) => {
    const s = getServices();
    let name = request.params.name ?? '';
    const original = request.headers.get('x-ms-original-url');
    if (original) {
      const p = new URL(original, 'https://placeholder.local').pathname;
      name = p === '/sitemap.xml' ? 'sitemap.xml' : p.replace(/^\/sitemaps\//, '');
    }
    if (name === '' || name === 'index') name = 'sitemap.xml';
    const parsed = sitemapParamsSchema.safeParse({ name });
    if (!parsed.success) throw new NotFoundError('Sitemap', name);

    const blobPath = parsed.data.name === 'sitemap.xml' ? 'sitemap-index.xml' : parsed.data.name;
    const file = await s.storage.download('sitemaps', blobPath);
    if (!file) throw new NotFoundError('Sitemap', name);
    const isGz = blobPath.endsWith('.gz');
    return {
      status: 200,
      body: file.stream as unknown as AsyncIterable<Uint8Array>,
      headers: {
        'Content-Type': isGz ? 'application/gzip' : 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
        ...(file.contentLength ? { 'Content-Length': String(file.contentLength) } : {}),
      },
    };
  }),
});
