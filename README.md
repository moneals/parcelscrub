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
./infra/deploy.ps1 -WhatIf         # az deployment sub what-if, no changes
```

- `web/` → Static Web App (Standard), static content only (`swa-cli.config.json` → `parcelscrub-prod`, no `apiLocation`).
- `api/` → Flex Consumption Function App, **linked** to the SWA, so `/api/*` and the `/building/*`, `/issue/*`,
  `/sitemap*` rewrites reach it through the SWA hostname. The package is `dist/` + a production `npm install`
  done in a staging copy of `api/` (npm workspaces hoist dependencies to the repo root).
- `ingest/` → one ACR image, four Container Apps Jobs (backfill / delta / nightly / migrate).
- Secrets live in Key Vault (`STRIPE-SECRET-KEY`, `STRIPE-WEBHOOK-SECRET`, `REPORT-SIGNING-KEY`) and reach the
  Function App as Key Vault references. Everything else uses managed identity (Cosmos vCore Entra ID, Storage, ACS).
