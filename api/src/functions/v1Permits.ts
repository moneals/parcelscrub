import { app } from '@azure/functions';
import type { V1Page, V1Permit } from '../../../shared/types/api.js';
import { binParamsSchema, v1PermitsQuerySchema } from '../../../shared/schemas/validation.js';
import { withV1 } from '../middleware/v1.js';
import { validateParams, validateQuery } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 19 — GET /api/v1/buildings/{bin}/permits?status=&since=&limit=&cursor= (paged, metered). */
app.http('v1Permits', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/buildings/{bin}/permits',
  handler: withV1(async (request, s) => {
    const { bin } = validateParams(request, binParamsSchema);
    const q = validateQuery(request, v1PermitsQuerySchema);
    if (!(await s.database.getBuilding(bin))) throw new NotFoundError('Building', bin);
    const page = await s.database.listPermits(bin, { status: q.status, since: q.since }, q.limit, q.cursor);
    const body: V1Page<V1Permit> = { data: page.items, next: page.next };
    return { status: 200, jsonBody: body };
  }),
});
