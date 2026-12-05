import { app } from '@azure/functions';
import { getServices } from '../services/registry.js';
import { renderAerial } from '../services/aerial.js';
import { withHandler } from '../middleware/withHandler.js';
import { originalPath } from '../utils/http.js';

const IMAGE_CACHE = { 'Cache-Control': 'public, max-age=2592000' } as const; // 30 d (Cloudflare caches .jpg)
const MISS_CACHE = { 'Cache-Control': 'public, max-age=86400' } as const;
const renderVersion = 'v1';

/**
 * GET /img/building/{bin}.jpg (SWA rewrite → /api/img/building). Aerial thumbnail with the footprint outlined:
 * served from Blob when already rendered, otherwise rendered once (see services/aerial.ts) and stored.
 */
app.http('buildingImage', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: 'img/building/{*file}',
  handler: withHandler(async (request) => {
    const s = getServices();
    const file = originalPath(request, '/img/building/', request.params.file);
    const bin = /^([1-5]\d{6})\.jpg$/.exec(file)?.[1];
    if (!bin) return { status: 404, headers: MISS_CACHE };
    const path = `aerial/${renderVersion}/${bin}.jpg`;

    const cached = await s.storage.download('images', path);
    if (cached) {
      return {
        status: 200,
        body: request.method === 'HEAD' ? undefined : (cached.stream as unknown as AsyncIterable<Uint8Array>),
        headers: {
          'Content-Type': 'image/jpeg',
          ...IMAGE_CACHE,
          ...(cached.contentLength ? { 'Content-Length': String(cached.contentLength) } : {}),
        },
      };
    }

    const building = await s.database.getBuilding(bin);
    if (!building) return { status: 404, headers: MISS_CACHE };
    const jpeg = await renderAerial(bin, building.geo);
    if (!jpeg) return { status: 404, headers: MISS_CACHE };
    await s.storage.upload('images', path, jpeg, 'image/jpeg');
    s.log.info({ bin, bytes: jpeg.length }, 'aerial thumbnail rendered');
    return {
      status: 200,
      body: request.method === 'HEAD' ? undefined : jpeg,
      headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(jpeg.length), ...IMAGE_CACHE },
    };
  }),
});
