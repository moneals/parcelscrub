import { app } from '@azure/functions';
import { violationParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { getIssueResponse } from '../services/readModel.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 7 — GET /api/issues/{violationId}: violation detail + plain-English code info. */
app.http('getIssue', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'issues/{violationId}',
  handler: withHandler(async (request) => {
    const { violationId } = validateParams(request, violationParamsSchema);
    const data = await getIssueResponse(getServices().database, violationId);
    if (!data) throw new NotFoundError('Violation', violationId);
    return { status: 200, jsonBody: data, headers: { 'Cache-Control': 'public, max-age=3600' } };
  }),
});
