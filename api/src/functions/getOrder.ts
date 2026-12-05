import { app } from '@azure/functions';
import type { OrderResponse } from '../../../shared/types/api.js';
import { orderParamsSchema } from '../../../shared/schemas/validation.js';
import { toBuildingView } from '../../../shared/domain/scorecard.js';
import { getServices } from '../services/registry.js';
import { renderAndStoreReport, reportLinks, subjectFor, toOrderView } from '../services/fulfillment.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { NO_STORE } from '../utils/http.js';

/**
 * Route 11 — GET /api/orders/{sessionId}: success-page polling (order + report readiness).
 * If the report is not ready and no other invocation holds its render lease, this call renders it.
 */
app.http('getOrder', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'orders/{sessionId}',
  handler: withHandler(async (request) => {
    const { sessionId } = validateParams(request, orderParamsSchema);
    const s = getServices();
    const order = await s.database.getOrder(sessionId);
    if (!order) throw new NotFoundError('Order', sessionId);

    let report = order.reportId ? await s.database.getReport(order.reportId) : null;
    // A no-op while another invocation holds the render lease; otherwise retries a failed or abandoned render.
    if (report && report.status !== 'ready') {
      report = await renderAndStoreReport(s, report._id).catch(() => report);
    }

    const building = order.bin ? await s.database.getBuilding(order.bin) : null;
    const subject = subjectFor(order, building ? toBuildingView(building).addressLine : undefined);
    const body: OrderResponse = {
      order: toOrderView(order, subject),
      report: report
        ? {
            status: report.status,
            links: report.status === 'ready' ? reportLinks(s, report) : undefined,
            pageCount: report.pageCount,
            rowCount: report.rowCount,
            sizes: report.sizes,
          }
        : { status: 'none' },
    };
    return { status: 200, jsonBody: body, headers: NO_STORE };
  }),
});
