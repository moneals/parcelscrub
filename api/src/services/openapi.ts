/** OpenAPI 3.1 spec for the developer API (/api/v1) — RapidAPI / Apify import. Inline to avoid dist path issues. */
import { DEV_API_TIERS } from '../../../shared/domain/pricing.js';

const errorRef = { $ref: '#/components/schemas/Error' };
const err = (description: string) => ({ description, content: { 'application/json': { schema: errorRef } } });
const binParam = { name: 'bin', in: 'path', required: true, schema: { type: 'string', pattern: '^[1-5]\\d{6}$' }, example: '3031427' };
const pagingParams = [
  { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 } },
  { name: 'cursor', in: 'query', schema: { type: 'string' } },
  { name: 'since', in: 'query', schema: { type: 'string', format: 'date' } },
  { name: 'status', in: 'query', schema: { type: 'string' } },
];
const std = { '401': err('Missing or invalid API key'), '429': err('Rate limit or monthly quota exceeded') };
const ok = (schema: Record<string, unknown>) => ({
  description: 'OK',
  headers: {
    'X-RateLimit-Limit': { schema: { type: 'integer' } },
    'X-RateLimit-Remaining': { schema: { type: 'integer' } },
    'X-RateLimit-Reset': { schema: { type: 'integer' } },
  },
  content: { 'application/json': { schema } },
});
const obj = { type: 'object', additionalProperties: true };

export function buildOpenApi(serverUrl: string): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'parcelscrub NYC Building Data API',
      version: '1.0.0',
      description:
        'Violations, permits, complaints and Local Law compliance for every NYC building (BIN), built from NYC Open Data. ' +
        Object.values(DEV_API_TIERS)
          .map((t) => `${t.name}: $${t.priceUsd}/mo, ${t.quotaMonthly.toLocaleString('en-US')} req/mo, ${t.ratePerMin}/min`)
          .join(' · '),
    },
    servers: [{ url: `${serverUrl}/api/v1` }],
    security: [{ ApiKey: [] }],
    paths: {
      '/buildings/{bin}': {
        get: { operationId: 'getBuilding', summary: 'Building profile + summary', parameters: [binParam], responses: { '200': ok({ type: 'object', properties: { data: obj, meta: obj } }), '404': err('Unknown BIN'), ...std } },
      },
      '/buildings/{bin}/violations': {
        get: {
          operationId: 'listViolations',
          summary: 'Paged violations',
          parameters: [binParam, { name: 'source', in: 'query', schema: { type: 'string', enum: ['dob', 'ecb', 'oath', 'hpd', 'dobsafety'] } }, ...pagingParams],
          responses: { '200': ok({ type: 'object', properties: { data: { type: 'array', items: obj }, next: { type: ['string', 'null'] } } }), '404': err('Unknown BIN'), '422': err('Invalid query'), ...std },
        },
      },
      '/buildings/{bin}/permits': {
        get: { operationId: 'listPermits', summary: 'Paged permits & jobs', parameters: [binParam, ...pagingParams], responses: { '200': ok({ type: 'object', properties: { data: { type: 'array', items: obj }, next: { type: ['string', 'null'] } } }), '404': err('Unknown BIN'), ...std } },
      },
      '/buildings/{bin}/local-laws': {
        get: { operationId: 'getLocalLaws', summary: 'LL11/126/152/97 status', parameters: [binParam], responses: { '200': ok({ type: 'object', properties: { data: obj, meta: obj } }), '404': err('Unknown BIN'), ...std } },
      },
      '/search': {
        get: {
          operationId: 'search',
          summary: 'Lookup by address, BIN, BBL or violation number',
          parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 120 } }],
          responses: { '200': ok({ type: 'object', properties: { data: { type: 'array', items: obj } } }), '422': err('Invalid query'), ...std },
        },
      },
      '/issues/{violationId}': {
        get: {
          operationId: 'getIssue',
          summary: 'Violation detail',
          parameters: [{ name: 'violationId', in: 'path', required: true, schema: { type: 'string' }, example: 'ecb-35912345X' }],
          responses: { '200': ok({ type: 'object', properties: { data: obj, meta: obj } }), '404': err('Unknown violation'), ...std },
        },
      },
      '/usage': {
        get: {
          operationId: 'getUsage',
          summary: 'Current-period usage for the calling key',
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: { tier: { type: 'string' }, used: { type: 'integer' }, quota: { type: 'integer' }, resetsAt: { type: 'string', format: 'date-time' } } } } } },
            '401': err('Missing or invalid API key'),
          },
        },
      },
    },
    components: {
      securitySchemes: { ApiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' } },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', enum: ['VALIDATION_ERROR', 'BAD_REQUEST', 'UNAUTHORIZED', 'NOT_FOUND', 'FORBIDDEN', 'RATE_LIMITED', 'INTERNAL_ERROR'] },
                message: { type: 'string' },
                details: {},
              },
            },
          },
        },
      },
    },
  };
}
