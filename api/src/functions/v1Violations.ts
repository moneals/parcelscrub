import { app } from '@azure/functions';
import type { V1Page, V1Violation } from '../../../shared/types/api.js';
import { binParamsSchema, v1ViolationsQuerySchema } from '../../../shared/schemas/validation.js';
import { withV1 } from '../middleware/v1.js';
import { validateParams, validateQuery } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 18 — GET /api/v1/buildings/{bin}/violations?source=&status=&since=&limit=&cursor= (paged, metered). */
app.http('v1Violations', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/buildings/{bin}/violations',
  handler: withV1(async (request, s) => {
    const { bin } = validateParams(request, binParamsSchema);
    const q = validateQuery(request, v1ViolationsQuerySchema);
    if (!(await s.database.getBuilding(bin))) throw new NotFoundError('Building', bin);
    const page = await s.database.listViolations(bin, { source: q.source, status: q.status, since: q.since }, q.limit, q.cursor);
    const body: V1Page<V1Violation> = {
      data: page.items.map(({ raw: _raw, respondentName: _name, ...v }) => v),
      next: page.next,
    };
    return { status: 200, jsonBody: body };
  }),
});
