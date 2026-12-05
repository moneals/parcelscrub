import { app } from '@azure/functions';
import { getServices } from '../services/registry.js';
import { getHomeResponse } from '../services/readModel.js';
import { withHandler } from '../middleware/withHandler.js';
import { PUBLIC_CACHE } from '../utils/http.js';

/**
 * GET /api/buildings/high-risk — "recent high-risk buildings" for the Search page (ApiClient.getHome).
 * Not in the plan's route table; added because the Search page renders this list.
 */
app.http('getHighRisk', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'buildings/high-risk',
  handler: withHandler(async () => {
    const data = await getHomeResponse(getServices().database);
    return { status: 200, jsonBody: data, headers: PUBLIC_CACHE };
  }),
});
