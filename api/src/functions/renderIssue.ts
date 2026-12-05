import { app } from '@azure/functions';
import type { InitialData } from '../../../shared/types/api.js';
import { localLawSchema, violationCodeSchema, violationIdSchema } from '../../../shared/schemas/validation.js';
import { codePath } from '../../../shared/domain/slug.js';
import { getServices } from '../services/registry.js';
import { getCodeResponse, getIssueResponse } from '../services/readModel.js';
import { breadcrumbLd, injectPage, loadTemplate, type SeoHead } from '../services/renderer.js';
import { withHandler } from '../middleware/withHandler.js';
import { originalPath, PUBLIC_CACHE } from '../utils/http.js';
import { notFoundHtml } from '../utils/notFoundHtml.js';

const usd = (n?: number) => (n == null ? 'n/a' : `$${n.toLocaleString('en-US')}`);

/**
 * Route 3 — GET /issue/{violationId} | /issue/code/{code} | /issue/local-law/{law}
 * (SWA rewrite → /api/render/issue). Selective indexing (plan R4): minor/closed violations get `noindex`.
 */
app.http('renderIssue', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: 'render/issue/{*path}',
  handler: withHandler(async (request) => {
    const s = getServices();
    const base = s.config.publicBaseUrl;
    const rest = decodeURIComponent(originalPath(request, '/issue/', request.params.path));
    const segs = rest.split('/').filter(Boolean);
    const template = await loadTemplate(s.config.indexHtmlPath, s.config.templateBaseUrl, s.config.indexHtmlUrl);
    const notFound = () => notFoundHtml(template, base, `/issue/${rest}`);

    let seo: SeoHead;
    let initial: InitialData;

    if (segs[0] === 'local-law' && segs.length === 2) {
      const law = localLawSchema.safeParse(segs[1]);
      if (!law.success) return notFound();
      const data = await getCodeResponse(s.database, law.data);
      if (!data?.guide) return notFound();
      const path = `/issue/local-law/${law.data}`;
      seo = {
        title: `${data.guide.title} — Deadlines, Cycles & Penalties | parcelscrub`,
        description: data.guide.summary,
        canonicalUrl: `${base}${path}`,
        ogType: 'article',
        jsonLd: [
          { '@context': 'https://schema.org', '@type': 'Article', headline: data.guide.title, description: data.guide.summary },
          breadcrumbLd(base, [
            { name: 'NYC Buildings', path: '/' },
            { name: 'Local Laws', path: '/issue/local-law/ll11' },
            { name: data.guide.shortName, path },
          ]),
        ],
      };
      initial = { page: 'localLaw', data };
    } else if (segs[0] === 'code' && segs.length === 2) {
      const code = violationCodeSchema.safeParse(segs[1]);
      if (!code.success) return notFound();
      const data = await getCodeResponse(s.database, code.data);
      if (!data?.detail) return notFound();
      const path = codePath(data.code);
      seo = {
        title: `${data.detail.agency} ${data.code}: ${data.detail.title} — What it means & how to cure | parcelscrub`,
        description: data.plainEnglish.slice(0, 300),
        canonicalUrl: `${base}${path}`,
        ogType: 'article',
        jsonLd: [
          breadcrumbLd(base, [
            { name: 'NYC Buildings', path: '/' },
            { name: 'Violation codes', path },
            { name: data.code, path },
          ]),
        ],
      };
      initial = { page: 'code', data };
    } else if (segs.length === 1) {
      const id = violationIdSchema.safeParse(segs[0]);
      if (!id.success) return notFound();
      const data = await getIssueResponse(s.database, id.data);
      if (!data) return notFound();
      const v = data.violation;
      seo = {
        title: `${v.sourceLabel} ${v.recordNo} at ${data.building.addressLine} — ${v.status} | parcelscrub`,
        description:
          `${v.sourceLabel} violation ${v.recordNo} issued ${v.issueDate} at ${data.building.addressLine}, ${data.building.cityLine}: ` +
          `${v.description}. Status ${v.status}; penalty ${usd(v.penaltyUsd)}, balance ${usd(v.balanceDueUsd)}.`,
        canonicalUrl: `${base}${v.canonicalPath}`,
        robots: v.indexable ? 'index,follow' : 'noindex,follow',
        ogType: 'article',
        jsonLd: [
          breadcrumbLd(base, [
            { name: 'NYC Buildings', path: '/' },
            { name: data.building.addressLine, path: data.building.canonicalPath },
            { name: `${v.sourceLabel} ${v.recordNo}`, path: v.canonicalPath },
          ]),
        ],
      };
      initial = { page: 'issue', data };
    } else {
      return notFound();
    }

    const html = injectPage(template, seo, initial);
    return {
      status: 200,
      body: request.method === 'HEAD' ? undefined : html,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...PUBLIC_CACHE },
    };
  }),
});
