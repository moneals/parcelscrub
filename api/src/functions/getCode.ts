import { app } from '@azure/functions';
import { codeParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { getCodeResponse } from '../services/readModel.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 8 — GET /api/codes/{code}: violation code explainer or Local Law guide (ll11|ll126|ll152|ll97). */
app.http('getCode', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'codes/{code}',
  handler: withHandler(async (request) => {
    const { code } = validateParams(request, codeParamsSchema);
    const data = await getCodeResponse(getServices().database, code);
    if (!data) throw new NotFoundError('Code', code);
    return { status: 200, jsonBody: data, headers: { 'Cache-Control': 'public, max-age=86400' } };
  }),
});
