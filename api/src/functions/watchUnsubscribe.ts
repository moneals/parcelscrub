import { app } from '@azure/functions';
import { tokenParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';

/**
 * Route 15b — GET /api/watch/unsubscribe/{token}: removes a free preview, or opts a paid Watchdog
 * subscription out of alert emails (billing is managed in the Customer Portal) → 302.
 */
app.http('watchUnsubscribe', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'watch/unsubscribe/{token}',
  handler: withHandler(async (request) => {
    const { token } = validateParams(request, tokenParamsSchema);
    const s = getServices();
    const preview = await s.database.deletePreviewByUnsubscribeToken(token);
    if (preview) {
      return { status: 302, headers: { Location: `/building/${preview.bin}?watch=unsubscribed`, 'Cache-Control': 'no-store' } };
    }
    const sub = await s.database.findSubscriptionByUnsubscribeToken(token);
    if (!sub) throw new NotFoundError('Unsubscribe link');
    await s.database.upsertSubscription({ ...sub, emailOptOut: true });
    return { status: 302, headers: { Location: '/watchdog?alerts=paused', 'Cache-Control': 'no-store' } };
  }),
});
