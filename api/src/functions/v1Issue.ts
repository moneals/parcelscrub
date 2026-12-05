import { app } from '@azure/functions';
import type { V1Envelope, V1Violation } from '../../../shared/types/api.js';
import { violationParamsSchema } from '../../../shared/schemas/validation.js';
import { violationIdToDocId } from '../../../shared/domain/slug.js';
import { withV1 } from '../middleware/v1.js';
import { v1Meta } from '../middleware/apiKeyAuth.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 22 — GET /api/v1/issues/{violationId}: violation detail (metered). */
app.http('v1Issue', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/issues/{violationId}',
  handler: withV1(async (request, s, _caller, context) => {
    const { violationId } = validateParams(request, violationParamsSchema);
    const v = await s.database.getViolation(violationIdToDocId(violationId));
    if (!v) throw new NotFoundError('Violation', violationId);
    const { raw: _raw, respondentName: _name, ...data } = v;
    const body: V1Envelope<V1Violation> = { data, meta: v1Meta(context.invocationId) };
    return { status: 200, jsonBody: body };
  }),
});
