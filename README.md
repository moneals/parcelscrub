# parcelscrub

Programmatic-SEO due-diligence site for every NYC building. See `.azure/project-plan.md` for the approved plan.

| Workspace | What | Runtime |
|-----------|------|---------|
| `web/` | React + Vite + Fluent UI v9 SPA (Azure Static Web Apps) | browser |
| `api/` | Azure Functions (Node 22, v4 model) on a Flex Consumption Function App linked to the SWA as its backend: SSR-lite renderer, public JSON API, Stripe, reports, Watchdog, `/api/v1` developer API | Functions |
| `ingest/` | Container Apps Jobs worker: Socrata bulk backfill, SODA deltas, summary recompute, sitemaps, Watchdog alerts | Node 22 container |
| `shared/` | DTOs, Zod schemas, domain rules, Cosmos DB (Mongo vCore) collections + indexes | TS (compiled into each service) |

## Local development

```bash
npm install                     # all workspaces (root lockfile)
npm run build                   # shared → web → api → ingest
npm run typecheck

docker compose up -d mongo azurite          # emulators (mongo:7 replica set + Azurite)
cp .env.example .env                        # ingest settings (Windows: copy .env.example .env)
cp api/local.settings.json.example api/local.settings.json   # API settings (fill Stripe test keys)

npm --prefix ingest run migrate             # schema migrations: collections + indexes (NO data); `migrate:status` to list
# Small real ingestion (no seed data) — pull one building's records straight from NYC Open Data (SODA):
node --env-file=.env ingest/dist/ingest/src/cli.js pull 5zhs-2jue --where "bin='1015862'" --limit 50
node --env-file=.env ingest/dist/ingest/src/cli.js pull 64uk-42ks --where "bbl='1008350041'" --limit 50
node --env-file=.env ingest/dist/ingest/src/cli.js pull 6bgk-3dad --where "bin='1015862'" --limit 500
node --env-file=.env ingest/dist/ingest/src/cli.js recompute   # bin_summaries for the pulled BINs
# Full bulk loads (multi-GB): node --env-file=.env ingest/dist/ingest/src/cli.js backfill reference|all

npm --prefix api start                      # Functions host on :7071 (func start)
swa start parcelscrub                       # SWA emulator on :4280 (starts Vite :5173) with /building/*, /issue/* → render rewrites
npm run smoke                               # hit every API route (node scripts/smoke-api.mjs [baseUrl] [bin] [violationId])
stripe listen --forward-to localhost:7071/api/stripe/webhook
```

Stripe test mode prerequisites: every Checkout session uses `automatic_tax`, so **Stripe Tax must be active** (Dashboard →
Settings → Tax, with a head office address) or session creation fails. `STRIPE_WEBHOOK_SECRET` must match the
`whsec_…` printed by `stripe listen` (`stripe listen --print-secret`); an environment variable of the same name
overrides `local.settings.json` for a single `func start`.

The SPA talks to the live API through `web/src/api/index.ts` (`httpClient`, relative `/api`). Without real Stripe
test keys in `api/local.settings.json`, checkout / portal / webhook return `503 SERVICE_UNAVAILABLE` and health
reports `payments:false` (degraded) — everything else works. In Development the SSR renderer pulls its template
from the Vite dev server (`SWA_INDEX_HTML_URL`) so `/building/*` and `/issue/*` pages hydrate with HMR; it falls back to
`web/dist/index.html` (`SWA_INDEX_HTML_PATH`, run `npm --prefix web run build`).

Ingest reads environment variables; load `.env` with `node --env-file=.env ingest/dist/ingest/src/cli.js <command>`.

## Azure deployment (production)

Infrastructure is Bicep under `infra/` (subscription scope, resource group `rg-parcelscrub-prod-fba2`, eastus2).
`infra/deploy.ps1` provisions/updates it with `az deployment sub create` and then deploys the code:

```powershell
./infra/deploy.ps1                 # infra + ingest image (az acr build) + api (Flex zip) + web (SWA) + migrations + health
./infra/deploy.ps1 -SkipInfra      # code only
./infra/deploy.ps1 -WhatIfOnly     # az deployment sub what-if, no changes
```

- `web/` → Static Web App (Standard), static content only (`swa-cli.config.json` → `parcelscrub-prod`, no `apiLocation`).
- `api/` → Flex Consumption Function App, **linked** to the SWA, so `/api/*` and the `/building/*`, `/issue/*`,
  `/sitemap*` rewrites reach it through the SWA hostname. The package is `dist/` + a production `npm install`
  done in a staging copy of `api/` (npm workspaces hoist dependencies to the repo root).
- `ingest/` → one ACR image, five Container Apps Jobs (backfill / delta / nightly / migrate / scaler).
- Secrets live in Key Vault (`STRIPE-SECRET-KEY`, `STRIPE-WEBHOOK-SECRET`, `REPORT-SIGNING-KEY`) and reach the
  Function App as Key Vault references. Everything else uses managed identity (Cosmos vCore Entra ID, Storage, ACS).
  Set them with `./infra/set-stripe-secrets.ps1`; the optional `SOCRATA-APP-TOKEN` with `./infra/set-socrata-token.ps1`.
- Building images: `/img/building/{bin}.jpg` (SWA rewrite → `api` `buildingImage`) renders the NYC 2024 orthoimagery
  (NYC OTI, CC BY 4.0 — credited on every image) with the Socrata footprint outlined, once per BIN, into Blob
  `images/aerial/v1/`; Cloudflare caches it 30 days. Bump `renderVersion` to re-render all. The API package installs
  `sharp` for linux-x64 (`deploy.ps1`).
- Street View: the building page links to Google Maps Street View. With the optional `GOOGLE-MAPS-EMBED-KEY`
  (Maps Embed API — free; restrict the key to that API and `https://www.parcelscrub.com/*`), set with
  `./infra/set-google-maps-key.ps1`, it opens as an embedded panorama instead.
- Temporary Cosmos scale-up: `deploy.ps1` passes the live compute tier, so a manual scale to M25 survives redeploys.
  The `ingest-scaler` job (:15/:45) returns M25 → M20 once no backfill/delta/nightly execution is running, `dirty_bins`
  ≤ 10,000, and the time is 09:00–11:00 UTC — a tier change makes the cluster unreachable for ~3 minutes.
- Production Mongo is `docdb-grailmetric` in the `grailmetric` resource group (shared with Grailmetric; migrated and
  verified 2026-12-07, the dedicated `cosmos-parcelscrub-prod-fba2` cluster was deleted). `useSharedMongo` defaults to
  `true`; `deploy.ps1` preserves the Function App's current Mongo host and only `-UseSharedMongo:$false` provisions a
  dedicated cluster again. Shared mode omits the `ingest-scaler` job so ParcelScrub never changes the shared cluster's
  tier, and the ParcelScrub managed identities have cluster-wide administrator access on it.
- Backfills are resumable: every 100k rows the Socrata `:id` cursor is saved in `ingest_state.backfill`, a re-run of a
  failed dataset (`./infra/start-backfill.ps1 -Datasets <id>`) continues from it, and a running job waits out database
  outages (up to 8 × 60 s) instead of failing.
- Shared-cluster load: `ingest-delta` runs every 3 hours and stops after 20 minutes (14 for datasets, the rest for
  summary recompute; unfinished work resumes next run). Recompute runs in batches of up to 100 BINs
  (`RECOMPUTE_BATCH_SIZE`) and at most 5,000 stored records (`RECOMPUTE_MAX_RECORDS`; a larger BIN runs alone)
  and pauses after each batch
  (`RECOMPUTE_PAUSE_RATIO` × the batch's duration, default 2; 0 disables). 311 complaints are counted server-side, not
  loaded (the summary only uses their counts). Throttle heavy backfills (e.g. 311) with
  `./infra/start-backfill.ps1 -Datasets erm2-nwe9 -BatchSize 200 -WritePauseMs 500` (sets `INGEST_BATCH_SIZE` and
  `INGEST_WRITE_PAUSE_MS`, a pause after each bulk write).
- Logging (Log Analytics cap 1 GB/day, $2.76/GB): successful API requests are recorded only as Application Insights
  requests; the API logs 5xx and > 5 s requests as warnings, and `host.json` keeps function-level host logs at Warning.
- API reads retry transient database errors (GET/HEAD, 0.4 s then 1.5 s) and return `503` + `Retry-After` if the
  database is still unavailable; unhandled errors are logged at Error severity in Application Insights.
- Alerts (`infra/modules/alerts.bicep`) email the deploying Azure user: `/api/health` failing from 2 of 3 regions,
  ≥ 5 API 5xx in 15 min, any ingest job failure/timeout, Cosmos CPU ≥ 95 % for 1 h, storage ≥ 80 %.
- One-off ingest commands: `./infra/run-ingest.ps1 <command> [args]` (e.g. `codes`, `ll97-list`).
  `./infra/issue-api-key.ps1 -Channel apify -Tier scale` generates a developer API key locally, registers only its
  hash, and leaves the key on the clipboard (never printed).
- The custom email domain's verification resets whenever the domain resource is re-applied; `deploy.ps1` re-runs the
  DNS verification before and after each infrastructure deployment.
- RapidAPI: `RAPIDAPI-PROXY-SECRET` (Key Vault, `./infra/set-rapidapi-secret.ps1`) authenticates gateway traffic.
  Apify: the actor in `apify/` calls the API with its own key (`PARCELSCRUB_API_KEY` secret env var on the actor).

### Domain: https://www.parcelscrub.com (Cloudflare → SWA)

- DNS (Cloudflare zone `parcelscrub.com`): `www` CNAME → the SWA default hostname, **proxied**; apex `A 192.0.2.1`
  proxied (placeholder origin — every apex request is redirected).
- SWA custom domain `www.parcelscrub.com` was bound once with `az staticwebapp hostname set` while the record was
  DNS-only (CNAME validation). It is not in Bicep because validation cannot re-run behind the proxy.
- Cloudflare: SSL **Full (strict)**, Always Use HTTPS, min TLS 1.2; redirect rule `parcelscrub.com/*` →
  `https://www.parcelscrub.com/*` (301, path + query kept); cache rules: `/api/*` bypass, `/building/*`, `/issue/*`,
  `/sitemap.xml`, `/sitemaps/*` cached honoring origin `Cache-Control`; WAF skip (BIC/security level) for
  `POST /api/stripe/webhook`.
- `publicHostname` in `infra/main.bicep` drives `PUBLIC_BASE_URL` (canonical links, report/email links, sitemaps,
  Stripe return URLs). The renderer reads `index.html` from the SWA origin (`SWA_ORIGIN_URL`), not through Cloudflare.
- Stripe live webhook `parcelscrub-prod` → `https://www.parcelscrub.com/api/stripe/webhook` (API version
  `2025-02-24.acacia`, matching the `stripe` package).
- The SWA custom domain is the **default domain** (portal → Custom domains → Set default), so
  `*.azurestaticapps.net` redirects to `https://www.parcelscrub.com`.
- Edge cache purge: ingest runs purge changed building URLs with `CLOUDFLARE-API-TOKEN` (Key Vault; Zone → Cache
  Purge on `parcelscrub.com` only; set with `./infra/set-cloudflare-token.ps1`). Runs touching more than 3,000 URLs
  purge everything once instead (Cloudflare API rate limits).

### Analytics: Google Analytics 4 + Microsoft Clarity

- GA4 account/property `ParcelScrub` (`G-FWZN3WT7WH`) and Clarity project `zz7778swmx`, injected into production
  builds only by `web/vite.config.ts` (SSR pages inherit them via `index.html`).
- Excluded traffic: IP `206.195.75.86` (GA4 internal traffic rule + active "Internal Traffic" data filter; Clarity
  Settings → IP blocking) — update both if the office IP changes. Admin browsers opt out by visiting any page with
  `?analytics=off` (stored in localStorage; `?analytics=on` reverses it).

### Email: alerts@parcelscrub.com

The Email Service has a customer-managed domain `parcelscrub.com` with sender `alerts`. Its DNS records live in
Cloudflare (DNS only): `ms-domain-verification` TXT, SPF TXT `v=spf1 include:spf.protection.outlook.com -all`, and the
`selector1/selector2-azurecomm-prod-net._domainkey` DKIM CNAMEs. `deploy.ps1` links the domain to ACS and switches
`ACS_EMAIL_SENDER` only while all four verification states are `Verified`; otherwise mail falls back to the
Azure-managed `DoNotReply@…azurecomm.net` sender.
