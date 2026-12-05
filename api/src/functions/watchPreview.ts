import { app } from '@azure/functions';
import type { WatchPreviewResponse } from '../../../shared/types/api.js';
import { watchPreviewSchema } from '../../../shared/schemas/validation.js';
import { toBuildingView } from '../../../shared/domain/scorecard.js';
import { getServices } from '../services/registry.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { ConflictError, NotFoundError } from '../errors/errorTypes.js';
import { newId, randomToken } from '../utils/ids.js';
import { watchConfirmEmail } from '../utils/emailTemplates.js';

/**
 * Route 14 — POST /api/watch/preview: free alert-preview capture with double opt-in.
 * 202 pending (confirmation email sent) · 409 already confirmed for this BIN · 404 unknown BIN · 422 invalid.
 */
app.http('watchPreview', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'watch/preview',
  handler: withHandler(async (request) => {
    const { email, bin } = await validateBody(request, watchPreviewSchema);
    const s = getServices();
    const building = await s.database.getBuilding(bin);
    if (!building) throw new NotFoundError('Building', bin);

    let preview = await s.database.findPreview(email, bin);
    if (preview?.confirmed) throw new ConflictError('You are already receiving alerts for this building');
    if (!preview) {
      preview = {
        _id: newId(),
        email,
        bin,
        confirmed: false,
        confirmToken: randomToken(),
        unsubscribeToken: randomToken(),
        createdAt: new Date().toISOString(),
      };
      await s.database.insertPreview(preview);
    }
    const base = s.config.publicBaseUrl;
    const v = toBuildingView(building);
    await s.email.send(
      watchConfirmEmail(
        email,
        `${v.addressLine}, ${v.cityLine}`,
        `${base}/api/watch/confirm/${preview.confirmToken}`,
        `${base}/api/watch/unsubscribe/${preview.unsubscribeToken}`,
      ),
    );
    const body: WatchPreviewResponse = { pending: true };
    return { status: 202, jsonBody: body };
  }),
});
