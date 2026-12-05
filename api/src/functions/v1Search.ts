import { app } from '@azure/functions';
import type { SearchResult } from '../../../shared/types/api.js';
import { searchQuerySchema } from '../../../shared/schemas/validation.js';
import { search } from '../services/readModel.js';
import { withV1 } from '../middleware/v1.js';
import { validateQuery } from '../middleware/validateRequest.js';

/** Route 21 — GET /api/v1/search?q=: address / BIN / BBL / violation lookup (metered). */
app.http('v1Search', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/search',
  handler: withV1(async (request, s) => {
    const { q, limit } = validateQuery(request, searchQuerySchema);
    const { results } = await search(s.database, q, limit);
    const body: { data: SearchResult[] } = { data: results };
    return { status: 200, jsonBody: body };
  }),
});
