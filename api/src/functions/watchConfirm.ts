import { app } from '@azure/functions';
import { tokenParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/** Route 15a — GET /api/watch/confirm/{token}: confirm the double opt-in → 302 back to the building page. */
app.http('watchConfirm', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'watch/confirm/{token}',
  handler: withHandler(async (request) => {
    const { token } = validateParams(request, tokenParamsSchema);
    const s = getServices();
    const preview = await s.database.confirmPreview(token);
    if (!preview) throw new NotFoundError('Confirmation link');
    return { status: 302, headers: { Location: `/building/${preview.bin}?watch=confirmed`, 'Cache-Control': 'no-store' } };
  }),
});
