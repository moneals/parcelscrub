import { app } from '@azure/functions';
import type { V1Envelope } from '../../../shared/types/api.js';
import type { LocalLawStatus } from '../../../shared/types/entities.js';
import { binParamsSchema } from '../../../shared/schemas/validation.js';
import { withV1 } from '../middleware/v1.js';
import { v1Meta } from '../middleware/apiKeyAuth.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 20 — GET /api/v1/buildings/{bin}/local-laws: LL11 / LL126 / LL152 / LL97 status (metered). */
app.http('v1LocalLaws', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/buildings/{bin}/local-laws',
  handler: withV1(async (request, s, _caller, context) => {
    const { bin } = validateParams(request, binParamsSchema);
    const summary = await s.database.getSummary(bin);
    if (!summary) throw new NotFoundError('Building', bin);
    const body: V1Envelope<Record<string, LocalLawStatus>> = { data: summary.localLaw, meta: v1Meta(context.invocationId) };
    return { status: 200, jsonBody: body };
  }),
});
