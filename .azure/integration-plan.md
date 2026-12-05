# Integration Plan — parcelscrub

> Hand-off from `azure-project-scaffold` → `azure-project-integrate`. Scaffold built clean; frontend still on mock data.
> Plan: `.azure/project-plan.md` (Status: Awaiting Integration). API Login: **No** (no auth UI/endpoints).

## Build / verify (all pass at hand-off)
- `npm install` (root, npm workspaces: `shared`, `web`, `api`, `ingest`; single root `package-lock.json`)
- `npm run build` · `npm run typecheck` · `npm test` (no tests yet; `--passWithNoTests`)

## Emulators
- `docker compose up -d mongo azurite` → mongo:7 **single-node replica set** `rs0` on :27017 (transactions), Azurite :10000-10002.
- Mongo URL (dev): `mongodb://localhost:27017/parcelscrub?directConnection=true`

## Backend — `api/` (SWA managed Azure Functions, Node 22, v4, ESM)
- Settings: copy `api/local.settings.json.example` → `api/local.settings.json` (git-ignored; already created with dev defaults). Fill `STRIPE_SECRET_KEY` (`sk_test_…`) and `STRIPE_WEBHOOK_SECRET` (`stripe listen --forward-to localhost:7071/api/stripe/webhook`).
- Build: `npm --prefix api run build` (tsc, `rootDir: ".."` → handlers at `dist/api/src/functions/*.js`, `main` matches).
- Run: `npm --prefix api start` (`func start`) · port **7071** · health **`GET /api/health`** (200 healthy/degraded, 503 unhealthy).
- Composition root: `api/src/services/registry.ts` (`getServices()` auto-inits). `AZURE_FUNCTIONS_ENVIRONMENT=Development` → local mongo/Azurite; otherwise Entra ID (Mongo OIDC via `COSMOSDB_HOST`) + managed identity Blob (`STORAGE_ACCOUNT_URL`) + ACS (`ACS_ENDPOINT`).
- Renderer template: `SWA_INDEX_HTML_PATH=../web/dist/index.html` (build web first) → else fetches `${PUBLIC_BASE_URL}/index.html` → else built-in shell.
- SWA rewrites (`web/public/staticwebapp.config.json`): `/building/*` → `/api/render/building`, `/issue/*` → `/api/render/issue`, `/sitemap.xml` & `/sitemaps/*` → `/api/sitemaps`; handlers read `x-ms-original-url`. Direct local probes: `/api/render/building/{bin}/{slug}`, `/api/render/issue/{id}`.
- Full local stack with rewrites: `swa start` (uses `swa-cli.config.json`, :4280).

## API route inventory (method + path) — `api/src/functions/*.ts`
| # | Method | Path | Handler |
|---|--------|------|---------|
| 1 | GET | /api/health | health.ts |
| 2 | GET/HEAD | /api/render/building/{*path} (← /building/{bin}/{slug}) | renderBuilding.ts |
| 3 | GET/HEAD | /api/render/issue/{*path} (← /issue/{id}, /issue/code/{code}, /issue/local-law/{law}) | renderIssue.ts |
| 4 | GET | /api/sitemaps/{*name} (← /sitemap.xml, /sitemaps/{type}-{n}.xml.gz) | sitemaps.ts |
| 5 | GET | /api/buildings/{bin} | getBuilding.ts |
| 5b | GET | /api/buildings/high-risk (added: Search page list → `ApiClient.getHome`) | getHighRisk.ts |
| 6 | GET | /api/search?q=&limit= | search.ts |
| 7 | GET | /api/issues/{violationId} (`ecb-35912345X`) | getIssue.ts |
| 8 | GET | /api/codes/{code} (violation code or `ll11/ll126/ll152/ll97`) | getCode.ts |
| 9 | POST | /api/checkout | checkout.ts |
| 10 | POST | /api/stripe/webhook | stripeWebhook.ts |
| 11 | GET | /api/orders/{sessionId} | getOrder.ts |
| 12 | GET | /api/reports/{token}/{format} | downloadReport.ts |
| 13 | POST | /api/reports/resend | resendReport.ts |
| 14 | POST | /api/watch/preview | watchPreview.ts |
| 15 | GET | /api/watch/confirm/{token} · /api/watch/unsubscribe/{token} | watchConfirm.ts · watchUnsubscribe.ts |
| 16 | POST | /api/portal | portal.ts |
| 17 | GET | /api/v1/buildings/{bin} | v1GetBuilding.ts |
| 18 | GET | /api/v1/buildings/{bin}/violations | v1Violations.ts |
| 19 | GET | /api/v1/buildings/{bin}/permits | v1Permits.ts |
| 20 | GET | /api/v1/buildings/{bin}/local-laws | v1LocalLaws.ts |
| 21 | GET | /api/v1/search?q= | v1Search.ts |
| 22 | GET | /api/v1/issues/{violationId} | v1Issue.ts |
| 23 | GET | /api/v1/usage | v1Usage.ts |
| 24 | GET | /api/v1/openapi.json | v1OpenApi.ts |
- v1 auth: `X-API-Key: ps_live_…` (sha256 lookup in `api_keys`) or RapidAPI `X-RapidAPI-Proxy-Secret`. Quotas 10k/100k/500k per month, 10/60/300 per min; `X-RateLimit-*` headers.
- Errors: `{ error: { code, message, details } }` — codes in `shared/types/api.ts` `ERROR_CODES`.
- Stripe: Tax ON (`automatic_tax` every session); Watchdog bump = Single plan, 30-day trial; caps 1/10/50 BINs.

## Frontend — `web/` (React + Vite + Fluent UI v9)
- Build: `npm --prefix web run build` · Dev: `npm --prefix web run dev` (:5173, proxies `/api` → :7071; preview-embeddable `host/allowedHosts/strictPort:false`).
- **API seam to swap**: `web/src/api/index.ts` → change `export const api: ApiClient = mockClient;` to `httpClient` (`web/src/api/httpClient.ts`, already implements every `ApiClient` method against the routes above).
- `ApiClient` (`web/src/api/types.ts`): getHome, search, getBuilding, getIssue, getCode, createCheckout, getOrder, resendReport, watchPreview, openPortal, getDevUsage.
- **Delete after swap**: `web/src/api/mockClient.ts`, `web/src/mocks/` (`buildings.ts`, `issues.ts`, `orders.ts`), `web/src/api/previewState.ts`, `web/src/components/MockStateSwitcher.tsx` (+ its render in the app shell). No local duplicated types — types come from `@shared/*`.
- SSR hydration: `web/src/hooks/useInitialData.ts` reads `window.__INITIAL_DATA__` (`InitialData` union in `shared/types/api.ts`; pages `home|building|issue|code|localLaw|notFound`). `web/index.html` markers: `<!--ps:head-->` (after `<title>`), `<!--ps:data-->` (before module script). Verify `notFound` page data renders NotFound.
- Optional: `BuildingSummaryView.recordCount` now exists — show "5 of N records" on the Building teaser.

## Shared types
- `shared/` (`@parcelscrub/shared`). api/ingest import by **relative path** (`../../../shared/...js`, compiled into each `dist/`). web imports via Vite/tsconfig alias **`@shared/*`** → `../shared/*`.

## Database — Azure Cosmos DB for MongoDB vCore (dev: mongo:7)
- Prod sizing decision: **M20/M25, HA off** (scale to M30/M40 for initial backfill). Database `parcelscrub`.
- Collections + indexes (source of truth): `shared/db/collections.ts` (`COLLECTIONS`, `INDEXES`, incl. TTLs: `dirty_bins` 7 d, `api_usage.expiresAt`, `stripe_events` 30 d; unique `watch_previews {email,bin}`).
- Migration tool: none yet — current runner `npm --prefix ingest run indexes` (`ensure-indexes`, idempotent). Integrate: formalize as migrations (e.g. `migrate-mongo`, dir `db/migrations/`) driven from `INDEXES`.
- Connection env: dev `COSMOSDB_CONNECTION_STRING`; prod `COSMOSDB_HOST` (+ Entra ID), `COSMOSDB_DATABASE`.
- **NO seed data.** Do not create seed scripts/fixtures in the database. Real data comes only from `ingest` (Socrata).

## Ingest — `ingest/` (Container Apps Jobs)
- Build: `npm --prefix ingest run build` · CLI: `node --env-file=.env ingest/dist/ingest/src/cli.js <backfill <id|all|reference> | delta [id] | nightly | ensure-indexes | recompute [bin…] | sitemaps | datasets>`
- Env: copy `.env.example` → `.env` (`INGEST_ENVIRONMENT=Development`). Image: `docker build -f ingest/Dockerfile .` / `docker compose --profile jobs run --rm ingest <cmd>`.
- Stubbed / to verify: Socrata field names per normalizer (`TODO(verify)`), LL97 covered list (CSV via `LL97_COVERED_LIST_URL`; XLSX parser TODO), LL152 CD schedule + LL97 limits table (`TODO(verify)`), hash-diff delta strategy (registry flag only).

## Services
| Service | Class | Env |
|---------|-------|-----|
| Cosmos DB for MongoDB vCore | Essential | COSMOSDB_CONNECTION_STRING / COSMOSDB_HOST |
| Blob Storage (raw/ reports/ sitemaps/) | Essential | STORAGE_CONNECTION_STRING / STORAGE_ACCOUNT_URL |
| Static Web Apps | Essential | SWA_INDEX_HTML_PATH, PUBLIC_BASE_URL |
| Stripe | Essential | STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET |
| Report signing | Essential | REPORT_SIGNING_KEY |
| Container Apps Jobs / Socrata | Essential | SOCRATA_APP_TOKEN |
| ACS Email | Enhancement (log-only fallback) | ACS_CONNECTION_STRING / ACS_ENDPOINT, ACS_EMAIL_SENDER |
| Cloudflare purge | Enhancement (skip) | CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID |
| RapidAPI / Apify | Enhancement | RAPIDAPI_PROXY_SECRET |
| App Insights, Key Vault | Enhancement | APPLICATIONINSIGHTS_CONNECTION_STRING, KEY_VAULT_URI |

## Integrate checklist
1. `docker compose up -d mongo azurite`; run index migration (no seed).
2. `npm run build`; `npm --prefix api start`; probe every route above (expect 404/422 on empty DB, 200 health, 400 webhook w/o signature, 401 v1 w/o key).
3. Swap `web/src/api/index.ts` → `httpClient`; delete mock files listed above; `npm --prefix web run build`.
4. End-to-end via `swa start` (:4280): `/`, `/building/{bin}` (SSR HTML has meta + JSON-LD + `__INITIAL_DATA__`), checkout with Stripe test mode + `stripe listen`.
5. Deploy note: SWA managed `api` must ship prebuilt `dist/` with a production install inside `api/` (workspace hoisting puts deps at root).
