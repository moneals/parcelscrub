import { app } from '@azure/functions';
import type { V1Usage } from '../../../shared/types/api.js';
import { withV1 } from '../middleware/v1.js';
import { identifyCaller } from '../middleware/apiKeyAuth.js';
import { yyyymm } from '../utils/ids.js';

/** Route 23 — GET /api/v1/usage: current-period usage for the calling key (not metered). */
app.http('v1Usage', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'v1/usage',
  handler: withV1(
    async (request, s) => {
      const caller = await identifyCaller(request, s);
      const now = new Date();
      const used = await s.database.getUsage(caller.keyHash, yyyymm(now));
      const body: V1Usage = {
        tier: caller.key.tier,
        used,
        quota: caller.key.quotaMonthly,
        resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
      };
      return { status: 200, jsonBody: body, headers: { 'Cache-Control': 'no-store' } };
    },
    { meter: false },
  ),
});
