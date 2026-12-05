import { app } from '@azure/functions';
import type { SentResponse } from '../../../shared/types/api.js';
import { portalRequestSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { portalEmail } from '../utils/emailTemplates.js';

/**
 * Route 16 — POST /api/portal: emails a Stripe Customer Portal magic link to the customer.
 * Always 202 (does not reveal whether the email has a customer record).
 */
app.http('portal', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'portal',
  handler: withHandler(async (request) => {
    const { email } = await validateBody(request, portalRequestSchema);
    const s = getServices();
    const url = await s.payments.createPortalLink(email, `${s.config.publicBaseUrl}/watchdog`);
    if (url) await s.email.send(portalEmail(email, url));
    const body: SentResponse = { sent: true };
    return { status: 202, jsonBody: body };
  }),
});
