import { app } from '@azure/functions';
import { reportDownloadParamsSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { withHandler } from '../middleware/withHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { ForbiddenError, GoneError, NotFoundError } from '../errors/errorTypes.js';

const FILE: Record<'pdf' | 'csv' | 'json', { type: string; name: string }> = {
  pdf: { type: 'application/pdf', name: 'dossier.pdf' },
  csv: { type: 'text/csv; charset=utf-8', name: 'records.csv' },
  json: { type: 'application/json', name: 'records.json' },
};

/** Route 12 — GET /api/reports/{token}/{format}: HMAC-signed download streamed from Blob (403 bad sig, 410 expired). */
app.http('downloadReport', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'reports/{token}/{format}',
  handler: withHandler(async (request) => {
    const { token, format } = validateParams(request, reportDownloadParamsSchema);
    const s = getServices();
    const verified = s.signing.verify(token);
    if (!verified.ok) {
      if (verified.reason === 'expired') throw new GoneError('This download link has expired — request a new one');
      throw new ForbiddenError('Invalid download link');
    }
    const report = await s.database.getReport(verified.payload);
    if (!report) throw new NotFoundError('Report');
    const path = report.blob[format];
    if (report.status !== 'ready' || !path) throw new NotFoundError('Report file', format);
    const blobPath = path.replace(/^reports\//, '');
    const file = await s.storage.download('reports', blobPath);
    if (!file) throw new NotFoundError('Report file', format);
    return {
      status: 200,
      body: file.stream as unknown as AsyncIterable<Uint8Array>,
      headers: {
        'Content-Type': FILE[format].type,
        'Content-Disposition': `attachment; filename="parcelscrub-${report.bin}-${FILE[format].name}"`,
        'Cache-Control': 'private, no-store',
        ...(file.contentLength ? { 'Content-Length': String(file.contentLength) } : {}),
      },
    };
  }),
});
