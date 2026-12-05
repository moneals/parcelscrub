export interface CheckoutLineItem {
  name: string;
  description?: string;
  unitAmountUsd: number;
  /** When set, the line item is a recurring monthly price. */
  recurring?: boolean;
}

export interface CheckoutSessionInput {
  mode: 'payment' | 'subscription';
  lineItems: CheckoutLineItem[];
  metadata: Record<string, string>;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string;
  trialPeriodDays?: number;
  /** Always true for parcelscrub (Stripe Tax ON, plan R12). */
  automaticTax: boolean;
}

export interface CheckoutCompleted {
  sessionId: string;
  customerId: string | null;
  subscriptionId: string | null;
  email: string | null;
  amountTotalUsd: number;
  metadata: Record<string, string>;
  createdAt: string;
}

/** Normalized payment events — keeps the Stripe SDK out of handlers. */
export type PaymentEvent =
  | { id: string; type: 'checkout.completed'; session: CheckoutCompleted }
  | { id: string; type: 'subscription.updated'; subscriptionId: string; status: string; trialEndsAt?: string }
  | { id: string; type: 'subscription.deleted'; subscriptionId: string }
  | { id: string; type: 'invoice.paid'; subscriptionId: string | null }
  | { id: string; type: 'ignored'; rawType: string };

export interface IPaymentService {
  createCheckoutSession(input: CheckoutSessionInput): Promise<{ id: string; url: string }>;
  /** Verifies the Stripe-Signature header; throws on an invalid signature. */
  parseWebhook(rawBody: string, signature: string): PaymentEvent;
  /** Returns a Customer Portal URL for the customer with this email, or null if none exists. */
  createPortalLink(email: string, returnUrl: string): Promise<string | null>;
  /** Current subscription state from Stripe — webhook events can arrive out of order, so never trust payload status. */
  getSubscriptionState(subscriptionId: string): Promise<{ status: string; trialEndsAt?: string }>;
  healthCheck(): Promise<boolean>;
}
