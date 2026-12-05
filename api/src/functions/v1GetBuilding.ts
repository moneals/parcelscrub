import { app } from '@azure/functions';
import type { V1Building, V1Envelope } from '../../../shared/types/api.js';
import { binParamsSchema } from '../../../shared/schemas/validation.js';
import { toBuildingView, toSummaryView } from '../../../shared/domain/scorecard.js';
import { withV1 } from '../middleware/v1.js';
import { v1Meta } from '../middleware/apiKeyAuth.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 17 — GET /api/v1/buildings/{bin}: full building profile + summary (metered). */
app.http('v1GetBuilding', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/buildings/{bin}',
  handler: withV1(async (request, s, _caller, context) => {
    const { bin } = validateParams(request, binParamsSchema);
    const [building, summary] = await Promise.all([s.database.getBuilding(bin), s.database.getSummary(bin)]);
    if (!building || !summary) throw new NotFoundError('Building', bin);
    const body: V1Envelope<V1Building> = {
      data: { building: toBuildingView(building), summary: toSummaryView(summary) },
      meta: v1Meta(context.invocationId),
    };
    return { status: 200, jsonBody: body };
  }),
});
