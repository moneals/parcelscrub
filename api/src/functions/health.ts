import { app } from '@azure/functions';
import type { HealthResponse, HealthStatus } from '../../../shared/types/api.js';
import { getServices } from '../services/registry.js';
import { withHandler } from '../middleware/withHandler.js';
import { NO_STORE } from '../utils/http.js';

/**
 * Route 1 — GET /api/health (and /api/v1/health for API-marketplace health checks, which are relative to the
 * /api/v1 base URL). healthy → 200, degraded (Enhancement down) → 200, unhealthy (Essential down) → 503.
 * Unauthenticated and unmetered on both routes.
 */
const healthHandler = withHandler(async () => {
  let services: Record<string, boolean>;
  let essentialOk: boolean;
  try {
    const s = getServices();
    const [database, storage, payments, email] = await Promise.all([
      s.database.healthCheck().catch(() => false),
      s.storage.healthCheck().catch(() => false),
      s.payments.healthCheck().catch(() => false),
      s.email.healthCheck().catch(() => false),
    ]);
    services = { database, storage, payments, email };
    // Locally (Development) unconfigured Stripe test keys only degrade health; in Azure they are Essential.
    essentialOk = database && storage && (payments || s.config.isDevelopment);
  } catch {
    services = { database: false, storage: false, payments: false, email: false };
    essentialOk = false;
  }
  const all = Object.values(services).every(Boolean);
  const status: HealthStatus = all ? 'healthy' : essentialOk ? 'degraded' : 'unhealthy';
  const body: HealthResponse = { status, services };
  return { status: status === 'unhealthy' ? 503 : 200, jsonBody: body, headers: NO_STORE };
});

app.http('health', { methods: ['GET'], authLevel: 'anonymous', route: 'health', handler: healthHandler });
app.http('v1Health', { methods: ['GET'], authLevel: 'anonymous', route: 'v1/health', handler: healthHandler });
