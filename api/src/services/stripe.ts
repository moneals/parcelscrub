import Stripe from 'stripe';
import type {
  CheckoutSessionInput,
  IPaymentService,
  PaymentEvent,
} from './interfaces/IPaymentService.js';

import { ServiceUnavailableError } from '../errors/errorTypes.js';

const toCents = (usd: number) => Math.round(usd * 100);

/** Real-looking Stripe secret / restricted key (rejects empty values and `sk_test_REPLACE_ME` placeholders). */
export const isStripeKeyConfigured = (key: string | undefined): key is string =>
  !!key && /^(sk|rk)_(test|live)_[A-Za-z0-9]{16,}$/.test(key) && !/REPLACE/i.test(key);
const isWebhookSecretConfigured = (secret: string | undefined): secret is string =>
  !!secret && /^whsec_[A-Za-z0-9]{16,}$/.test(secret) && !/REPLACE/i.test(secret);

const UNCONFIGURED = 'Payments are not configured (set STRIPE_SECRET_KEY to a Stripe test/live key)';

/** Map Stripe connectivity / credential failures to 503 instead of a generic 500. */
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof Stripe.errors.StripeAuthenticationError || err instanceof Stripe.errors.StripePermissionError) {
      throw new ServiceUnavailableError('Payments are temporarily unavailable (Stripe rejected the API key)');
    }
    if (err instanceof Stripe.errors.StripeConnectionError || err instanceof Stripe.errors.StripeAPIError) {
      throw new ServiceUnavailableError('Payments are temporarily unavailable');
    }
    throw err;
  }
}

/**
 * Concrete IPaymentService over Stripe (Checkout, Billing, Customer Portal, webhooks).
 * A missing / placeholder key does not crash the app: payment routes answer 503 SERVICE_UNAVAILABLE and
 * `healthCheck()` reports false, while free pages keep working.
 */
export class StripePaymentService implements IPaymentService {
  private readonly stripe: Stripe | null;
  private readonly webhookSecret: string | undefined;
  constructor(secretKey: string | undefined, webhookSecret: string | undefined) {
    this.stripe = isStripeKeyConfigured(secretKey)
      ? new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: 'parcelscrub' } })
      : null;
    this.webhookSecret = isWebhookSecretConfigured(webhookSecret) ? webhookSecret : undefined;
  }

  get configured(): boolean {
    return this.stripe !== null;
  }

  private client(): Stripe {
    if (!this.stripe) throw new ServiceUnavailableError(UNCONFIGURED);
    return this.stripe;
  }

  async createCheckoutSession(input: CheckoutSessionInput): Promise<{ id: string; url: string }> {
    const stripe = this.client();
    const params: Stripe.Checkout.SessionCreateParams = {
      mode: input.mode,
      line_items: input.lineItems.map((li) => ({
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: toCents(li.unitAmountUsd),
          tax_behavior: 'exclusive',
          product_data: { name: li.name, ...(li.description ? { description: li.description } : {}) },
          ...(li.recurring ? { recurring: { interval: 'month' as const } } : {}),
        },
      })),
      metadata: input.metadata,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      automatic_tax: { enabled: input.automaticTax },
      billing_address_collection: 'auto',
      allow_promotion_codes: true,
      ...(input.customerEmail ? { customer_email: input.customerEmail } : {}),
    };
    if (input.mode === 'payment') {
      params.customer_creation = 'always';
      params.payment_intent_data = { metadata: input.metadata };
      params.invoice_creation = { enabled: true };
    } else {
      params.subscription_data = {
        metadata: input.metadata,
        ...(input.trialPeriodDays ? { trial_period_days: input.trialPeriodDays } : {}),
      };
    }
    const session = await guard(() => stripe.checkout.sessions.create(params));
    if (!session.url) throw new Error('Stripe did not return a Checkout URL');
    return { id: session.id, url: session.url };
  }

  parseWebhook(rawBody: string, signature: string): PaymentEvent {
    if (!this.webhookSecret) throw new ServiceUnavailableError('STRIPE_WEBHOOK_SECRET is not configured');
    const event = this.client().webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    switch (event.type) {
      case 'checkout.session.completed': {
        const s = event.data.object;
        return {
          id: event.id,
          type: 'checkout.completed',
          session: {
            sessionId: s.id,
            customerId: typeof s.customer === 'string' ? s.customer : (s.customer?.id ?? null),
            subscriptionId: typeof s.subscription === 'string' ? s.subscription : (s.subscription?.id ?? null),
            email: s.customer_details?.email ?? s.customer_email ?? null,
            amountTotalUsd: (s.amount_total ?? 0) / 100,
            metadata: (s.metadata ?? {}) as Record<string, string>,
            createdAt: new Date(s.created * 1000).toISOString(),
          },
        };
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const sub = event.data.object;
        return {
          id: event.id,
          type: 'subscription.updated',
          subscriptionId: sub.id,
          status: sub.status,
          trialEndsAt: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : undefined,
        };
      }
      case 'customer.subscription.deleted':
        return { id: event.id, type: 'subscription.deleted', subscriptionId: event.data.object.id };
      case 'invoice.paid': {
        const inv = event.data.object as Stripe.Invoice & { subscription?: string | { id: string } | null };
        const sub = inv.subscription;
        return {
          id: event.id,
          type: 'invoice.paid',
          subscriptionId: typeof sub === 'string' ? sub : (sub?.id ?? null),
        };
      }
      default:
        return { id: event.id, type: 'ignored', rawType: event.type };
    }
  }

  async createPortalLink(email: string, returnUrl: string): Promise<string | null> {
    const stripe = this.client();
    const customers = await guard(() => stripe.customers.list({ email, limit: 1 }));
    const customer = customers.data[0];
    if (!customer) return null;
    const session = await guard(() => stripe.billingPortal.sessions.create({ customer: customer.id, return_url: returnUrl }));
    return session.url;
  }

  async getSubscriptionState(subscriptionId: string): Promise<{ status: string; trialEndsAt?: string }> {
    const sub = await guard(() => this.client().subscriptions.retrieve(subscriptionId));
    return { status: sub.status, trialEndsAt: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : undefined };
  }

  async healthCheck(): Promise<boolean> {
    return this.configured; // No network call per probe; reports whether a real key is configured.
  }
}
