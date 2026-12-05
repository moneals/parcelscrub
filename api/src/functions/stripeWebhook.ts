import { app } from '@azure/functions';
import type { WebhookResponse } from '../../../shared/types/api.js';
import { getServices } from '../services/registry.js';
import { fulfillCheckout, renderAndStoreReport } from '../services/fulfillment.js';
import { withHandler } from '../middleware/withHandler.js';
import { BadRequestError, ServiceUnavailableError } from '../errors/errorTypes.js';
import type { ServiceRegistry } from '../services/registry.js';

const SUB_STATUSES = ['trialing', 'active', 'past_due', 'canceled', 'incomplete'] as const;

/** Applies Stripe's *current* subscription state, so out-of-order or replayed events can't regress it. */
async function syncSubscription(s: ServiceRegistry, subscriptionId: string): Promise<void> {
  const state = await s.payments.getSubscriptionState(subscriptionId);
  const status = SUB_STATUSES.find((x) => x === state.status) ?? (state.status === 'unpaid' ? 'past_due' : 'incomplete');
  await s.database.transaction(async (trx) => {
    await trx.updateSubscriptionsByStripeId(subscriptionId, { status, trialEndsAt: state.trialEndsAt });
    await trx.updateApiKeysByStripeId(subscriptionId, {
      status: status === 'active' || status === 'trialing' ? 'active' : status === 'canceled' ? 'revoked' : 'past_due',
    });
  });
}

/**
 * Route 10 — POST /api/stripe/webhook. Verifies the Stripe signature on the RAW body, then handles
 * checkout.session.completed, customer.subscription.*, invoice.paid. Idempotent on event.id via
 * `stripe_events`; the marker is removed again if processing fails so Stripe's retry re-runs it.
 */
app.http('stripeWebhook', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'stripe/webhook',
  handler: withHandler(async (request, context) => {
    const s = getServices();
    const signature = request.headers.get('stripe-signature');
    if (!signature) throw new BadRequestError('Missing Stripe-Signature header');
    const raw = await request.text();
    let event;
    try {
      event = s.payments.parseWebhook(raw, signature);
    } catch (err) {
      if (err instanceof ServiceUnavailableError) throw err; // webhook secret / Stripe key not configured
      throw new BadRequestError('Invalid Stripe signature');
    }

    const first = await s.database.markStripeEvent(event.id, event.type);
    if (!first) {
      const dup: WebhookResponse = { received: true, duplicate: true };
      return { status: 200, jsonBody: dup };
    }

    try {
      switch (event.type) {
        case 'checkout.completed': {
          const { reportId } = await fulfillCheckout(s, event.session);
          if (reportId) {
            // Render in the background and ACK Stripe immediately: a dossier render can take tens of seconds,
            // longer than Stripe's webhook timeout. If this work dies, order polling takes over once the lease lapses.
            void renderAndStoreReport(s, reportId).catch((err: unknown) =>
              s.log.warn({ err, reportId, invocationId: context.invocationId }, 'report pre-render failed'),
            );
          }
          break;
        }
        case 'subscription.updated':
          await syncSubscription(s, event.subscriptionId);
          break;
        case 'subscription.deleted':
          await s.database.transaction(async (trx) => {
            await trx.updateSubscriptionsByStripeId(event.subscriptionId, { status: 'canceled' });
            await trx.updateApiKeysByStripeId(event.subscriptionId, { status: 'revoked' });
          });
          break;
        case 'invoice.paid':
          // A paid invoice does not imply "active": the first invoice of a trial (order bump) is paid too.
          if (event.subscriptionId) await syncSubscription(s, event.subscriptionId);
          break;
        case 'ignored':
          break;
      }
    } catch (err) {
      await s.database.unmarkStripeEvent(event.id).catch(() => undefined);
      throw err;
    }

    const ok: WebhookResponse = { received: true };
    return { status: 200, jsonBody: ok };
  }),
});
