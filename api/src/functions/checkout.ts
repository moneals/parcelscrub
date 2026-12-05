import { app } from '@azure/functions';
import type { CheckoutResponse } from '../../../shared/types/api.js';
import { checkoutRequestSchema } from '../../../shared/schemas/validation.js';
import {
  BUILDING_DOSSIER_PRICE_USD,
  DEV_API_TIERS,
  STRIPE_AUTOMATIC_TAX,
  VIOLATION_DOSSIER_TIERS,
  WATCHDOG_BUMP_TRIAL_DAYS,
  WATCHDOG_PLANS,
} from '../../../shared/domain/pricing.js';
import { violationIdToDocId, titleCase } from '../../../shared/domain/slug.js';
import { getServices } from '../services/registry.js';
import type { CheckoutLineItem, CheckoutSessionInput } from '../services/interfaces/IPaymentService.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { NO_STORE } from '../utils/http.js';

/**
 * Route 9 — POST /api/checkout: Stripe Checkout Session for a building/violation dossier, Watchdog plan or
 * dev-API tier. Stripe Tax ON (automatic_tax) for every session. Watchdog order bump = Single plan with a
 * 30-day free trial added to a dossier purchase (session switches to subscription mode).
 */
app.http('checkout', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'checkout',
  handler: withHandler(async (request) => {
    const body = await validateBody(request, checkoutRequestSchema);
    const s = getServices();
    const base = s.config.publicBaseUrl;
    const items: CheckoutLineItem[] = [];
    const metadata: Record<string, string> = { kind: body.kind };
    let cancelPath = '/';
    let mode: CheckoutSessionInput['mode'] = 'payment';
    let trialPeriodDays: number | undefined;

    if (body.kind === 'building') {
      const building = await s.database.getBuilding(body.bin!);
      if (!building) throw new NotFoundError('Building', body.bin);
      const addr = titleCase(`${building.address.houseNo} ${building.address.street}`);
      items.push({ name: `Building Dossier — ${addr} (BIN ${building.bin})`, unitAmountUsd: BUILDING_DOSSIER_PRICE_USD });
      metadata.bin = building.bin;
      cancelPath = `/building/${building.bin}/${building.slug}`;
    } else if (body.kind === 'violation') {
      const violation = await s.database.getViolation(violationIdToDocId(body.violationId!));
      if (!violation) throw new NotFoundError('Violation', body.violationId);
      const tier = body.tier!;
      items.push({
        name: `Violation Resolution Dossier — ${violation.source.toUpperCase()} ${violation.sourceId}`,
        description: VIOLATION_DOSSIER_TIERS[tier].name,
        unitAmountUsd: tier,
      });
      Object.assign(metadata, { violationId: body.violationId!, bin: violation.bin, tier: String(tier) });
      cancelPath = `/issue/${body.violationId}`;
    } else if (body.kind === 'watchdog') {
      const plan = WATCHDOG_PLANS[body.plan!];
      if (body.bin) {
        if (!(await s.database.getBuilding(body.bin))) throw new NotFoundError('Building', body.bin);
        metadata.bin = body.bin;
      }
      items.push({ name: `Watchdog ${plan.name} — up to ${plan.binCap} BIN${plan.binCap > 1 ? 's' : ''}`, unitAmountUsd: plan.priceUsd, recurring: true });
      metadata.plan = plan.plan;
      mode = 'subscription';
      cancelPath = '/watchdog';
    } else {
      const tier = DEV_API_TIERS[body.devTier!];
      items.push({
        name: `parcelscrub Developer API — ${tier.name} (${tier.quotaMonthly.toLocaleString('en-US')} req/mo)`,
        unitAmountUsd: tier.priceUsd,
        recurring: true,
      });
      metadata.devTier = tier.tier;
      mode = 'subscription';
      cancelPath = '/developers';
    }

    if (body.watchdogBump && (body.kind === 'building' || body.kind === 'violation')) {
      const single = WATCHDOG_PLANS.single;
      items.push({ name: `Watchdog ${single.name} — first ${WATCHDOG_BUMP_TRIAL_DAYS} days free`, unitAmountUsd: single.priceUsd, recurring: true });
      metadata.watchdogBump = 'true';
      metadata.plan = 'single';
      mode = 'subscription';
      trialPeriodDays = WATCHDOG_BUMP_TRIAL_DAYS;
    }

    const session = await s.payments.createCheckoutSession({
      mode,
      lineItems: items,
      metadata,
      successUrl: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${base}${cancelPath}`,
      customerEmail: body.email,
      trialPeriodDays,
      automaticTax: STRIPE_AUTOMATIC_TAX,
    });
    const res: CheckoutResponse = { url: session.url };
    return { status: 200, jsonBody: res, headers: NO_STORE };
  }),
});
