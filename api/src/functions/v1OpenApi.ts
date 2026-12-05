import { app } from '@azure/functions';
import { getServices } from '../services/registry.js';
import { buildOpenApi } from '../services/openapi.js';
import { withHandler } from '../middleware/withHandler.js';

/** Route 24 — GET /api/v1/openapi.json: OpenAPI 3.1 spec (public, not metered). */
app.http('v1OpenApi', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/openapi.json',
  handler: withHandler(async () => {
    const { config } = getServices();
    return {
      status: 200,
      jsonBody: buildOpenApi(config.publicBaseUrl),
      headers: { 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' },
    };
  }),
});
