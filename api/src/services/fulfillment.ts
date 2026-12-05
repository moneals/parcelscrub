/**
 * Order fulfillment: report rendering + caching, signed links, Watchdog subscriptions, API keys.
 * Used by the Stripe webhook (pre-render on receipt, plan R2), order polling and resend.
 */
import type { OrderView, ReportLinks } from '../../../shared/types/api.js';
import type {
  BinSubscription,
  DevApiTier,
  DossierTier,
  Order,
  OrderKind,
  Report,
  WatchdogPlan,
} from '../../../shared/types/entities.js';
import { DEV_API_TIERS, REPORT_LINK_TTL_DAYS, WATCHDOG_PLANS } from '../../../shared/domain/pricing.js';
import { maskEmail } from '../../../shared/domain/mask.js';
import { codeKey, titleCase, violationIdToDocId } from '../../../shared/domain/slug.js';
import type { ServiceRegistry } from './registry.js';
import type { CheckoutCompleted } from './interfaces/IPaymentService.js';
import { newApiKey, newId, orderNumber, randomToken, sha256 } from '../utils/ids.js';
import { apiKeyEmail, reportReadyEmail } from '../utils/emailTemplates.js';

const DAY = 86_400_000;
/** Longer than the 45 s SWA managed-Functions timeout, so a lease only expires after its holder is gone. */
const RENDER_LEASE_MS = 90_000;
/** CSV/JSON carry the complete history (the PDF caps closed rows), so this is only a memory safety bound. */
const DOSSIER_MAX_ROWS_PER_TYPE = 25_000;

export function reportLinks(s: ServiceRegistry, report: Report): ReportLinks {
  const exp = new Date(report.expiresAt);
  const token = s.signing.sign(report._id, exp);
  const base = `${s.config.publicBaseUrl}/api/reports/${encodeURIComponent(token)}`;
  return { pdf: `${base}/pdf`, csv: `${base}/csv`, json: `${base}/json`, expiresAt: report.expiresAt };
}

const PRODUCT_NAMES: Record<OrderKind, string> = {
  building: 'Building Dossier',
  violation: 'Violation Resolution Dossier',
  watchdog: 'Watchdog subscription',
  devapi: 'Developer API subscription',
};

export function toOrderView(order: Order, subject?: string): OrderView {
  return {
    id: order._id,
    orderNo: order.orderNo,
    kind: order.kind,
    productName: PRODUCT_NAMES[order.kind],
    bin: order.bin,
    violationId: order.violationId,
    subject,
    amountUsd: order.amountUsd,
    status: order.status,
    paidAt: order.createdAt,
    emailMasked: maskEmail(order.email),
  };
}

/**
 * Renders (or reuses a cached render of) the dossier, stores PDF/CSV/JSON in Blob, emails links.
 * Only the caller that wins the render lease does the work; concurrent callers get the current report back.
 */
export async function renderAndStoreReport(s: ServiceRegistry, reportId: string): Promise<Report> {
  const report = await s.database.claimReportRender(reportId, RENDER_LEASE_MS);
  if (!report) {
    const current = await s.database.getReport(reportId);
    if (!current) throw new Error(`report ${reportId} not found`);
    return current;
  }
  const order = await s.database.getOrder(report.orderId);
  if (!order) throw new Error(`order ${report.orderId} not found`);

  try {
    const cached = await s.database.findReadyReport(report.kind, report.bin, report.summaryHash, report.violationId);
    let patch: Partial<Report>;
    if (cached && cached._id !== report._id) {
      patch = { blob: cached.blob, sizes: cached.sizes, pageCount: cached.pageCount, rowCount: cached.rowCount };
    } else {
      const building = await s.database.getBuilding(report.bin);
      if (!building) throw new Error(`building ${report.bin} not found`);
      const summary = await s.database.getSummary(report.bin);
      const generatedAt = new Date().toISOString();
      let rendered;
      if (report.kind === 'building') {
        if (!summary) throw new Error(`summary ${report.bin} not found`);
        const [violations, permits, complaints, certificates, filings] = await Promise.all([
          s.database.listViolations(report.bin, {}, DOSSIER_MAX_ROWS_PER_TYPE).then((p) => p.items),
          s.database.listPermits(report.bin, {}, DOSSIER_MAX_ROWS_PER_TYPE).then((p) => p.items),
          s.database.listComplaints(report.bin, DOSSIER_MAX_ROWS_PER_TYPE),
          s.database.listCertificates(report.bin),
          s.database.listFilings(report.bin),
        ]);
        rendered = await s.reports.renderBuilding({
          orderNo: order.orderNo,
          generatedAt,
          building,
          summary,
          violations,
          permits,
          complaints,
          certificates,
          filings,
        });
      } else {
        const violation = await s.database.getViolation(violationIdToDocId(report.violationId ?? ''));
        if (!violation) throw new Error(`violation ${report.violationId} not found`);
        const code = violation.code ? await s.database.getViolationCode(codeKey(violation.source, violation.code)) : null;
        rendered = await s.reports.renderViolation({
          orderNo: order.orderNo,
          generatedAt,
          tier: (order.tier ?? 39) as DossierTier,
          building,
          summary,
          violation,
          code,
        });
      }
      const prefix = `${report.bin}/${report._id}`;
      const [pdf, csv, json] = await Promise.all([
        s.storage.upload('reports', `${prefix}/dossier.pdf`, rendered.pdf, 'application/pdf'),
        s.storage.upload('reports', `${prefix}/records.csv`, rendered.csv, 'text/csv; charset=utf-8'),
        s.storage.upload('reports', `${prefix}/records.json`, rendered.json, 'application/json'),
      ]);
      patch = {
        blob: { pdf, csv, json },
        sizes: { pdf: rendered.pdf.length, csv: Buffer.byteLength(rendered.csv), json: Buffer.byteLength(rendered.json) },
        pageCount: rendered.pageCount,
        rowCount: rendered.rowCount,
      };
    }
    const ready: Report = { ...report, ...patch, status: 'ready', generatedAt: new Date().toISOString() };
    await s.database.transaction(async (trx) => {
      await trx.updateReport(report._id, { ...patch, status: 'ready', generatedAt: ready.generatedAt });
      await trx.updateOrder(order._id, { status: 'fulfilled' });
    });
    const subject = order.bin ? `BIN ${order.bin}` : (order.violationId ?? order.orderNo);
    await s.email.send(reportReadyEmail(order.email, order.orderNo, subject, reportLinks(s, ready)));
    return ready;
  } catch (err) {
    await s.database.updateReport(report._id, { status: 'failed', renderLeaseUntil: new Date().toISOString() });
    throw err;
  }
}

/** checkout.session.completed → order + report / subscription / API key (one transaction). */
export async function fulfillCheckout(s: ServiceRegistry, session: CheckoutCompleted): Promise<{ reportId?: string }> {
  const m = session.metadata;
  const kind = (m.kind ?? 'building') as OrderKind;
  const email = (session.email ?? '').toLowerCase();
  const now = new Date();
  const order: Order = {
    _id: session.sessionId,
    orderNo: orderNumber(session.sessionId, now),
    kind,
    bin: m.bin || undefined,
    violationId: m.violationId || undefined,
    tier: m.tier ? (Number(m.tier) as DossierTier) : undefined,
    plan: (m.plan || undefined) as WatchdogPlan | undefined,
    devTier: (m.devTier || undefined) as DevApiTier | undefined,
    email,
    amountUsd: session.amountTotalUsd,
    status: 'paid',
    createdAt: now.toISOString(),
  };

  let reportId: string | undefined;
  let issuedKey: { key: string; tier: DevApiTier } | null = null;

  await s.database.transaction(async (trx) => {
    if ((kind === 'building' || kind === 'violation') && order.bin) {
      const summary = await trx.getSummary(order.bin);
      reportId = newId();
      order.reportId = reportId;
      await trx.insertReport({
        _id: reportId,
        orderId: order._id,
        bin: order.bin,
        violationId: order.violationId,
        kind,
        status: 'rendering',
        blob: {},
        summaryHash: `${summary?.summaryHash ?? 'none'}${kind === 'violation' ? `:t${order.tier ?? 39}` : ''}`,
        expiresAt: new Date(now.getTime() + REPORT_LINK_TTL_DAYS * DAY).toISOString(),
      });
    }
    await trx.upsertOrder(order);

    const plan: WatchdogPlan | undefined = kind === 'watchdog' ? order.plan : m.watchdogBump === 'true' ? 'single' : undefined;
    if (plan && session.subscriptionId && session.customerId) {
      const cap = WATCHDOG_PLANS[plan].binCap;
      const sub: BinSubscription = {
        _id: newId(),
        stripeCustomerId: session.customerId,
        stripeSubscriptionId: session.subscriptionId,
        email,
        plan,
        bins: order.bin ? [order.bin].slice(0, cap) : [],
        status: m.watchdogBump === 'true' ? 'trialing' : 'active',
        lastAlertedHash: {},
        unsubscribeToken: randomToken(),
        createdAt: now.toISOString(),
      };
      await trx.upsertSubscription(sub);
    }

    if (kind === 'devapi' && order.devTier) {
      const def = DEV_API_TIERS[order.devTier];
      const key = newApiKey();
      await trx.insertApiKey({
        _id: sha256(key),
        prefix: `ps_live_•••${key.slice(-4)}`,
        tier: def.tier,
        channel: 'direct',
        email,
        stripeSubscriptionId: session.subscriptionId ?? undefined,
        quotaMonthly: def.quotaMonthly,
        ratePerMin: def.ratePerMin,
        status: 'active',
        createdAt: now.toISOString(),
      });
      issuedKey = { key, tier: def.tier };
    }
  });

  if (issuedKey) {
    const { key, tier } = issuedKey as { key: string; tier: DevApiTier };
    await s.email.send(apiKeyEmail(email, DEV_API_TIERS[tier].name, key, DEV_API_TIERS[tier].quotaMonthly));
  }
  return { reportId };
}

export function subjectFor(order: Order, addressLine?: string): string | undefined {
  if (addressLine) return `${titleCase(addressLine)}${order.bin ? ` (BIN ${order.bin})` : ''}`;
  return order.bin ? `BIN ${order.bin}` : order.violationId;
}
