import { app } from '@azure/functions';
import { binParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { getBuildingResponse } from '../services/readModel.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 5 — GET /api/buildings/{bin}: building profile + masked summary (SPA navigation). */
app.http('getBuilding', {
  methods: ['GET'],
  authLevel: 'anonymous',
  // length(7) keeps `buildings/high-risk` (getHighRisk) unambiguous.
  route: 'buildings/{bin:length(7)}',
  handler: withHandler(async (request) => {
    const { bin } = validateParams(request, binParamsSchema);
    const s = getServices();
    const data = await getBuildingResponse(s.database, bin, s.config.googleMapsEmbedKey);
    if (!data) throw new NotFoundError('Building', bin);
    return { status: 200, jsonBody: data, headers: { 'Cache-Control': 'public, max-age=3600' } };
  }),
});
