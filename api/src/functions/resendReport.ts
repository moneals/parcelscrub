import { app } from '@azure/functions';
import type { SentResponse } from '../../../shared/types/api.js';
import { resendReportSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { reportLinks } from '../services/fulfillment.js';
import { reportReadyEmail } from '../utils/emailTemplates.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { REPORT_LINK_TTL_DAYS } from '../../../shared/domain/pricing.js';

/** Route 13 — POST /api/reports/resend: re-send (fresh, re-signed) report links to the purchase email. */
app.http('resendReport', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'reports/resend',
  handler: withHandler(async (request) => {
    const { email, orderId } = await validateBody(request, resendReportSchema);
    const s = getServices();
    const order = await s.database.getOrder(orderId);
    if (!order || order.email !== email || !order.reportId) throw new NotFoundError('Order', orderId);
    const report = await s.database.getReport(order.reportId);
    if (!report || report.status !== 'ready') throw new NotFoundError('Report');

    const expiresAt = new Date(Date.now() + REPORT_LINK_TTL_DAYS * 86_400_000).toISOString();
    await s.database.updateReport(report._id, { expiresAt });
    const links = reportLinks(s, { ...report, expiresAt });
    await s.email.send(reportReadyEmail(order.email, order.orderNo, order.bin ? `BIN ${order.bin}` : order.orderNo, links));
    const body: SentResponse = { sent: true };
    return { status: 202, jsonBody: body };
  }),
});
