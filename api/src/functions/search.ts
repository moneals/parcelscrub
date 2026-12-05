import { app } from '@azure/functions';
import { searchQuerySchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { search } from '../services/readModel.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';

/** Route 6 — GET /api/search?q=: address / BIN / BBL / violation-number lookup. */
app.http('search', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'search',
  handler: withHandler(async (request) => {
    const { q, limit } = validateQuery(request, searchQuerySchema);
    const data = await search(getServices().database, q, limit);
    return { status: 200, jsonBody: data, headers: { 'Cache-Control': 'public, max-age=300' } };
  }),
});
