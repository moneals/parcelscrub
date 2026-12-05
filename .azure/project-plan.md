# Project Plan

**Status**: Awaiting Integration
**Created**: 2026-12-04
**Mode**: NEW

---

## 1. Project Overview

**Goal**: parcelscrub is a programmatic-SEO due-diligence site for every NYC building. It serves `/building/{bin}` and `/issue/{violation-id}` pages from a React + Vite SPA on Azure Static Web Apps (SWA). An SSR-lite Function injects meta tags, JSON-LD, and `window.__INITIAL_DATA__`. Search traffic converts to paid Stripe dossiers ($49 building, $19–$39 violation), **Watchdog** monitoring subscriptions ($29 / $99 / $249), and a metered developer API ($49 / $199 / $499). The data is greenfield: a separate ingestion worker builds every NYC dataset from Socrata bulk exports plus SODA incremental pulls into Azure Cosmos DB for MongoDB (vCore). The project is designed so that every module is independently testable.

**App Type**: SPA + API (plus a scheduled Background worker)

**API Login**: No

**Mode**: NEW

**Deployment Plan**: No deployment plan found

### Architecture

```
Browser / Googlebot
   │
Cloudflare (free proxy, Full-strict TLS; Cache Rule "cache everything" for /building/*, /issue/*, /sitemap*; respects origin max-age=86400)
   │
Azure Static Web Apps (Standard)
   ├─ static: ./web (React + Vite build, index.html template, assets on SWA edge)
   ├─ staticwebapp.config.json rewrites:
   │     /building/*  → /api/render/building/{*}
   │     /issue/*     → /api/render/issue/{*}
   │     /sitemap.xml, /sitemaps/* → /api/sitemaps/{*}
   └─ managed Functions ./api (Node 22, TS, v4 model, HTTP only)
         ├─ render: read built index.html once (cold start) → inject <title>, meta, canonical, JSON-LD, window.__INITIAL_DATA__ → Cache-Control: public, max-age=86400
         ├─ public JSON API, Stripe Checkout + webhook, signed report downloads, Customer Portal
         ├─ @react-pdf/renderer → PDF/CSV/JSON dossier cached in Blob (reports/)
         └─ developer API /api/v1/* (API-key metered, RapidAPI / Apify compatible)
   │                                  │
Azure Cosmos DB for MongoDB vCore ◄───┴─── Azure Container Apps Jobs ./ingest (Node 22 TS container)
   (single source of truth)              ├─ ingest-backfill (manual): Socrata bulk CSV → Blob raw/ → stream-parse → bulkWrite
Azure Blob Storage                       ├─ ingest-delta (hourly): SODA $where=:updated_at > watermark → upsert → dirty BINs
   raw/ reports/ sitemaps/               │     → recompute bin_summaries → Watchdog diff → ACS alerts → Cloudflare purge-by-URL
Azure Communication Services Email ◄─────┴─ ingest-nightly: sitemap shards, Local Law 60/30-day reminders, reference refresh
Stripe (Checkout, Billing, Customer Portal, webhooks) · RapidAPI / Apify (dev API marketplaces)
```

**Key decisions**

| Decision | Choice | Why |
|----------|--------|-----|
| Cosmos DB model | **Cosmos DB for MongoDB vCore** (M30 = 2 vCore / 8 GB RAM, 256 GB disk; free tier for dev) — **not RU** | (1) **Bulk loads:** backfilling ~120–150M source rows is compute-bound on vCore. The same load on RU needs huge provisioned RU/s or produces 429 storms. The initial load alone is about 1–2B RU (≈ $250–$500 on serverless) and must be redone on every re-backfill. (2) **Recompute:** the per-BIN summary recompute is aggregation-heavy (`$group`, `$lookup`, `$merge` across 6–8 collections for millions of BINs). vCore runs full MongoDB aggregation with compound and text indexes and no RU metering. On RU, each nightly recompute costs RUs unpredictably. (3) **Cost:** a flat ~$250/mo with storage billed per GB. The workload is predictable (a crawler-driven read flood is absorbed by Cloudflare), so flat compute beats per-request billing. You can scale up to M40 during backfill, then back down. |
| Ingest compute | **Azure Container Apps Jobs** (Consumption, 2 vCPU / 4 GiB) — **not Functions Flex Consumption** | (1) **Long runs:** backfills stream multi-GB exports (311 ≈ 40M rows, HPD violations ≈ 10M) for hours. A job replica can run with a 4–8 h `replicaTimeout`; a Flex timer function risks timeouts, scale-in, and checkpoint complexity. (2) **Operations:** one container image provides three jobs: manual backfill with `parallelism` per dataset, an hourly delta cron, and a nightly cron. The same code runs locally in docker-compose. (3) **Cost:** you pay per second only while running, within the monthly free grant. Managed identity reads Key Vault, Cosmos, and Blob. |
| SSR approach | Function-rendered HTML shell + client hydration (no Next.js) | One React codebase. Crawlers get full meta, JSON-LD, and data in HTML, while Cloudflare caches the HTML for 24 h, so origin load is roughly 1 Function call per URL per day. |
| PDF | `@react-pdf/renderer` in managed Functions | Pure JS within the 45 s limit. Output is cached in Blob by `(bin, snapshotHash)`, so a repeat purchase never re-renders. |
| Email | Azure Communication Services Email (custom domain, SPF/DKIM) | User choice; billed through Azure. |

### Milestones (in delivery order)

| # | Milestone | Scope | Exit criteria |
|---|-----------|-------|---------------|
| M0 | Foundations | npm-workspaces monorepo (`web`, `api`, `ingest`, `shared`); shared Zod contracts; docker-compose (MongoDB 7 + Azurite); CI lint/test | `npm test` green across workspaces |
| M1 | **Ingestion + data model** | Dataset registry; backfill/delta/nightly jobs; PAD + PLUTO + footprints → `buildings`; DOB/BIS/ECB/OATH/HPD/complaints/311/CO/LPC/Local Law loaders; `bin_summaries` recompute; `ingest_state` watermarks | ~1.1M BINs with summaries; hourly delta < 15 min; idempotent re-runs |
| M2 | **Building pages + SEO** | Renderer Function; SPA Home/Search and Building pages hydrating from `__INITIAL_DATA__`; JSON-LD (`Place`/`Residence` + `BreadcrumbList`); sitemap index + 50k-URL shards; Cloudflare cache rules; Search Console | Lighthouse SEO 100; crawlable HTML; no spinner on first paint |
| M3 | **Checkout + report** | Stripe Checkout ($49 dossier + Watchdog 30-day-free order bump); webhook → `orders`/`reports`; PDF/CSV/JSON generation cached in Blob; HMAC-signed links; ACS delivery email; success page | Test-mode purchase → email + download within 60 s |
| M4 | **Watchdog** | Plans $29 Single (1 BIN) / $99 Pro (10) / $249 Portfolio (50); `bin_subscriptions`; diff by `summaryHash`; alert emails; Local Law 60/30-day reminders; free alert-preview capture (double opt-in); Customer Portal | A seeded change triggers exactly one alert per subscriber |
| M5 | **Issue pages** | `/issue/{violation-id}`, `/issue/code/{code}`, `/issue/local-law/{ll11\|ll126\|ll152\|ll97}`; plain-English `violation_codes`; $19 / $29 / $39 Violation Resolution Dossier | Issue sitemaps live; selective indexing rules applied |
| M6 | **Developer API** | `/api/v1/*`; key issuance via Stripe ($49 / $199 / $499 tiers); monthly quota + per-minute throttle; RapidAPI proxy-secret path; Apify actor; OpenAPI 3.1 spec + `/developers` page | Listed on RapidAPI; quota enforcement tested |

### Risks & Open Decisions

| # | Risk / decision | Mitigation / recommendation |
|---|-----------------|-----------------------------|
| R1 | SWA managed Functions are **HTTP-only, have a 45 s timeout, and no managed identity** | The API uses connection strings in SWA app settings (secrets never in the repo). All scheduled work runs in Container Apps Jobs. If PDF cold starts or dev-API throughput hit limits, switch to **BYO Functions (Flex Consumption) linked to SWA Standard** without changing code. |
| R2 | `@react-pdf/renderer` bundle size and cold start | Lazy-import it only in the report function and pre-render the dossier on webhook receipt (before the buyer reaches the success page). |
| R3 | Millions of crawlable URLs vs origin load | Cloudflare "cache everything" with a 24 h edge TTL. After each delta, the worker purges changed BIN URLs (free-plan purge-by-URL, batched). Function responses set `Cache-Control: public, max-age=86400`. |
| R4 | Thin-content / index bloat on issue pages (millions of violations) | **Open decision:** include in sitemaps only open violations or violations with penalties ≥ $1k / Class B–C issued in the last 5 years; `noindex` closed or minor ones while still serving them. |
| R5 | Socrata `:updated_at` can change for *all* rows on some datasets (full republish) | Per-dataset strategy in the registry: system watermark → business-date watermark → hash-diff fallback; nightly row-count reconciliation. |
| R6 | 311 rows carry BBL/address, not BIN; multi-BIN lots | Map via PAD (BBL + address range → BIN). Ambiguous rows attach at lot level (`bbl`) and show on all BINs on the lot with a flag. Ingest only building-relevant complaint types. |
| R7 | **LL152 (gas piping)** and **LL97 covered-buildings list** are not Socrata datasets | LL152: derive the due cycle from the community-district schedule (PLUTO `cd`); filings not published → show as "due window" only. LL97: ingest DOB's annual Covered Buildings List (XLSX on nyc.gov) in the nightly job, plus LL84 benchmarking (`5zyy-y8am`) for the emissions estimate. **Open decision:** scrape DOB NOW Safety for LL152 GPS2 filings later. |
| R8 | SWO / vacate derivation spans several sources | Combine DOB violations / ECB codes, DOB complaint dispositions, and HPD Order to Repair/Vacate (`tb8q-a3ar`); rules unit-tested with fixtures. |
| R9 | Cosmos vCore sized small, no HA | **Decided:** start prod at M20/M25 without HA; temporarily scale up (M30/M40) for the initial backfill, then scale down; scale up permanently when load/revenue requires. Dev: free tier. HA off for now; daily backups are built in. |
| R10 | ACS Email new-domain sending quotas are low | Verify the custom domain early and request a quota increase before the M4 launch. Email is an Enhancement: the success page always shows the signed link. |
| R11 | Personal names (owners, respondents) in public data | Mask individual names in free teasers; show them only in paid dossiers; legal/disclaimer pages ("not legal advice; public records as of {date}"). |
| R12 | **Decisions** | **Stripe Tax: ON** (automatic_tax on all Checkout sessions). Dev-API quotas: **10k / 100k / 500k req/mo** ($49/$199/$499). Watchdog BIN caps: **1 / 10 / 50** ($29/$99/$249). Cosmos HA: **off**. Still default (not explicitly confirmed): signed-link TTL 30 days + re-send endpoint; violation dossier $19 single / $29 with hearing / $39 with lien or SWO. |

---

## 2. parcelscrub API — Azure Functions (SWA managed)

| Component | Technology |
|-----------|-----------|
| **Language** | TypeScript |
| **Runtime** | Node |
| **Framework** | Azure Functions |
| **Package Manager** | npm |
| **Test Runner** | vitest |
| **Mocking Library** | vi.mock |
| **Test Command** | npm test |
| **Orchestration** | docker-compose |

- **Location:** `./api`, deployed as SWA managed Functions (Node 22, v4 programming model, HTTP triggers only). It shares DTOs and Zod schemas from `./shared`.
- **Renderer:** loads `index.html` from the SWA build once per instance, escapes all injected values, and serializes `__INITIAL_DATA__` with `</script>`-safe encoding. Unknown BIN/violation → 404 HTML with `noindex`.
- **Payments:** Stripe Checkout Sessions with `metadata` = `{ kind, bin | violationId, plan }`. The webhook (`checkout.session.completed`, `customer.subscription.*`, `invoice.paid`) is idempotent on `event.id`.
- **Reports:** signed tokens use `HMAC-SHA256(reportId|exp)` and are served by streaming from Blob. PDFs, CSVs, and JSON are cached by `(bin, summaryHash)`.
- **Developer API:** quota counters live in `api_usage` (atomic `$inc`). It returns `X-RateLimit-*` headers and the shared error contract.

### Data Model — Cosmos DB for MongoDB vCore (database `parcelscrub`)

| Collection | `_id` / shard key | Key fields | Indexes |
|------------|-------------------|------------|---------|
| `buildings` | `bin` (string, 7 digits) | `bbl`, `boro`, `block`, `lot`, `address{houseNo,street,zip}`, `akas[]`, `geo{lat,lng}`, `pluto{yearBuilt,floors,unitsRes,bldgClass,zoning,cd}`, `landmark{individual,historicDistrict,lpcNo}`, `co{exists,latestNo,issued}`, `slug`, `updatedAt` | `bbl`; `akas.norm`; text(`address.norm`,`akas.norm`); `pluto.cd` |
| `bin_summaries` | `bin` | `dob{open}`, `ecb{unresolved,unpaidUsd}`, `permits{open}`, `swo{active,since}`, `vacate{active,source}`, `hpd{openA,openB,openC}`, `complaints90d`, `sr311_12mo`, `localLaw{ll11,ll126,ll152,ll97}` (status, cycle, dueDate, estPenalty), `titleAlert{level,reasons[]}`, `teaser[]` (masked last 10 events), `summaryHash`, `computedAt` | `titleAlert.level`; `computedAt` |
| `violations` | `${source}:${sourceId}` (`dob`, `ecb`, `oath`, `hpd`, `dobsafety`) | `bin`, `bbl`, `issueDate`, `status`, `code`, `description`, `penaltyUsd`, `balanceDueUsd`, `hearing{date,result}`, `class`, `raw` | `{bin:1,issueDate:-1}`; `{status:1,source:1}`; `code` |
| `permits_jobs` | `${source}:${jobOrPermitNo}` (`dobnow-job`, `dobnow-permit`, `bis-job`, `bis-permit`) | `bin`, `jobType`, `workType`, `status`, `filedAt`, `issuedAt`, `expiresAt`, `applicantMasked` | `{bin:1,filedAt:-1}`; `status` |
| `complaints` | `${source}:${id}` (`dob`, `311`, `hpd`) | `bin`, `bbl`, `category`, `receivedAt`, `status`, `disposition`, `binResolution` (`exact` \| `lot`) | `{bin:1,receivedAt:-1}`; `{bbl:1,receivedAt:-1}` |
| `ll_filings` | `${law}:${filingId}` | `bin`, `law` (`ll11`,`ll126`,`ll152`,`ll97`,`ll84`), `cycle`, `status` (`SAFE`,`SWARMP`,`UNSAFE`,…), `filedAt`, `dueDate`, `metrics` | `{bin:1,law:1}`; `dueDate` |
| `certificates` | `${source}:${coNo}` | `bin`, `type` (final/temporary), `issuedAt`, `occupancy` | `{bin:1,issuedAt:-1}` |
| `violation_codes` | `code` | `agency`, `title`, `plainEnglish`, `typicalCure[]`, `typicalPenaltyUsd`, `dossierTier` (19/29/39) | — |
| `ingest_state` | `datasetId` | `watermark`, `strategy`, `lastRunAt`, `rowsUpserted`, `backfill{status,blobPath}`, `schemaHash` | — |
| `dirty_bins` | `bin` | `reasons[]`, `markedAt` (TTL 7 d) | TTL |
| `orders` | Stripe `checkoutSessionId` | `kind` (`building`,`violation`,`watchdog`,`devapi`), `bin`/`violationId`, `email`, `amountUsd`, `status`, `reportId`, `createdAt` | `email`; `createdAt` |
| `reports` | `reportId` (ULID) | `orderId`, `bin`, `kind`, `blob{pdf,csv,json}`, `summaryHash`, `generatedAt`, `expiresAt` | `{bin:1,summaryHash:1}` |
| `bin_subscriptions` | ULID | `stripeCustomerId`, `stripeSubscriptionId`, `email`, `plan` (`single`,`pro`,`portfolio`), `bins[]`, `status`, `trialEndsAt`, `lastAlertedHash{bin:hash}`, `unsubscribeToken` | `bins`; `stripeSubscriptionId`; `status` |
| `watch_previews` | ULID | `email`, `bin`, `confirmed`, `confirmToken`, `createdAt` | `{email:1,bin:1}` unique |
| `api_keys` | `sha256(key)` | `tier` (`starter`,`growth`,`scale`), `channel` (`direct`,`rapidapi`,`apify`), `email`, `stripeSubscriptionId`, `quotaMonthly`, `ratePerMin`, `status` | `stripeSubscriptionId` |
| `api_usage` | `${keyHash}:${yyyymm}` | `count`, `lastAt` | — |
| `sitemap_shards` | `${type}-${n}` | `type` (`building`,`issue`,`code`), `urlCount`, `lastmod`, `blobPath` | — |

---

## 3. Frontend — Web App

| Component | Technology |
|-----------|-----------|
| **Language** | TypeScript |
| **Framework** | React + Vite |
| **Package Manager** | npm |
| **Test Runner** | vitest |
| **Mocking Library** | vi.mock |
| **Test Command** | npm test |

- **Location:** `./web`. React Router renders pages from `window.__INITIAL_DATA__` on first paint (no spinner); client-side navigation calls `/api/*`.
- **Free building page:** shows the scorecard, Local Law badges, and a masked teaser log. Full rows, names, and amounts are reserved for the paid dossier.
- **Conversion points:** a "Title Alert" callout + $49 Dossier CTA; a "Monitor this building" email capture; and a Watchdog 30-day-free order bump at checkout.

---

## 4. Ingestion Worker — Azure Container Apps Jobs

| Component | Technology |
|-----------|-----------|
| **Language** | TypeScript |
| **Runtime** | Node |
| **Framework** | Node.js worker (Azure Container Apps Jobs) |
| **Package Manager** | npm |
| **Test Runner** | vitest |
| **Mocking Library** | vi.mock |
| **Test Command** | npm test |
| **Orchestration** | docker-compose |

**Jobs** (one image, `node dist/cli.js <command>`):

| Job | Trigger | Timeout | Work |
|-----|---------|---------|------|
| `ingest-backfill` | Manual (`az containerapp job start --args <datasetId>`), parallelism 4 | 8 h | Stream `https://data.cityofnewyork.us/api/views/{id}/rows.csv?accessType=DOWNLOAD` → gzip to Blob `raw/{id}/{date}.csv.gz` → `csv-parse` stream → normalize → `bulkWrite` (unordered, 1,000/batch, upsert) → set watermark |
| `ingest-delta` | Cron `0 * * * *` | 45 min | For each dataset: SODA `/resource/{id}.json?$where=:updated_at > '{wm}'&$order=:updated_at&$limit=50000` (X-App-Token, paged) → upsert → `dirty_bins` → recompute `bin_summaries` (`$merge`) → diff `summaryHash` vs `bin_subscriptions.lastAlertedHash` → ACS alerts → Cloudflare purge-by-URL |
| `ingest-nightly` | Cron `0 7 * * *` (UTC) | 2 h | Reference refresh (PLUTO / PAD / LPC / LL97 list), sitemap index + 50k-URL gzip shards → Blob `sitemaps/`, Local Law 60/30-day reminders, Blob raw retention (30 d → Cool), row-count reconciliation |

**Dataset registry** (Socrata IDs checked against the NYC Open Data catalog on 2026-12-04):

| Domain | Dataset | ID | Join key | Delta strategy |
|--------|---------|----|----------|----------------|
| DOB NOW jobs | DOB NOW: Build – Job Application Filings | `w9ak-ipjd` | `bin` | `:updated_at` |
| DOB NOW permits | DOB NOW: Build – Approved Permits | `rbx6-tga4` | `bin` | `:updated_at` |
| DOB NOW (optional) | Limited Alteration Applications / Electrical Permit Applications | `xxbr-ypig` / `dm9a-ab7w` | `bin` | `:updated_at` |
| BIS jobs | DOB Job Application Filings | `ic3t-wcy2` | `bin__` | `:updated_at` |
| BIS permits | DOB Permit Issuance | `ipu4-2q9a` | `bin__` | `:updated_at` |
| DOB violations | DOB Violations | `3h2n-5cm9` | `bin` | `:updated_at` |
| ECB | DOB ECB Violations (balance due) | `6bgk-3dad` | `bin` | `:updated_at` |
| DOB NOW safety | DOB Safety Violations | `855j-jady` | `bin` | `:updated_at` |
| OATH | OATH Hearings Division Case Status (filter DOB) | `jz4z-kudi` | ticket → ECB no. | `:updated_at` |
| DOB complaints | DOB Complaints Received | `eabe-havv` | `bin` | `:updated_at` |
| 311 | 311 Service Requests 2020–Present / 2010–2019 (one-time) | `erm2-nwe9` / `76ig-c548` | `bbl` → PAD | `:updated_at` (building complaint types only) |
| HPD | Housing Maintenance Code Violations | `wvxf-dwi5` | `bin` | `:updated_at` |
| HPD | Order to Repair/Vacate Orders | `tb8q-a3ar` | `bin` | `:updated_at` |
| HPD (optional) | Housing Maintenance Code Complaints and Problems | `ygpa-z7cr` | `bbl` | `:updated_at` |
| LL11 / FISP | DOB NOW: Safety – Facades Compliance Filings | `xubg-57si` | `bin` | `:updated_at` |
| LL126 | DOB NOW: Safety – Parking Structure Compliance Filings | `9ycp-w8r6` | `bin` | `:updated_at` |
| LL152 | *Not on Open Data* — cycle derived from community district (PLUTO `cd`) | — | `bbl` | nightly rule |
| LL97 | DOB Covered Buildings List (annual XLSX, nyc.gov) + LL84 Benchmarking 2022–Present | — / `5zyy-y8am` | `bbl` / `bin` | nightly full |
| PLUTO | Primary Land Use Tax Lot Output | `64uk-42ks` | `bbl` | nightly full (quarterly release) |
| PAD | DCP Property Address Directory (BYTES zip, not Socrata) + AddressPoint | — / `uf93-f8nk` | `bin`/`bbl` | nightly check (quarterly) |
| Footprints | BUILDING (canonical BIN list) | `5zhs-2jue` | `bin` | nightly full |
| LPC | Individual Landmark & Historic District Building Database / Individual Landmark Sites / Historic Districts | `gpmc-yuvp` / `buis-pvji` / `skyk-mpzq` | `bin`/`bbl` | nightly full |
| CO | DOB Certificate of Occupancy (BIS) / DOB NOW: Certificate of Occupancy | `bs8b-p36w` / `pkdm-hqz6` | `bin` | `:updated_at` |

---

## 5. Services Required

| Azure Service | Role in App | Environment Variable | Default Value (Local) | Classification |
|---------------|------------|---------------------|----------------------|----------------|
| Cosmos DB for MongoDB (vCore) | Primary store: buildings, summaries, violations, orders, subscriptions, API keys | `COSMOSDB_CONNECTION_STRING` | `mongodb://localhost:27017/parcelscrub` | Essential |
| Blob Storage | Raw Socrata exports (`raw/`), cached dossiers (`reports/`), sitemap shards (`sitemaps/`) | `STORAGE_CONNECTION_STRING` | `UseDevelopmentStorage=true` | Essential |
| Static Web Apps (Standard) | Hosts `./web` + managed Functions `./api`; route rewrites | `SWA_INDEX_HTML_PATH` | `../web/dist/index.html` | Essential |
| Container Apps Jobs + Environment | Runs `./ingest` backfill / delta / nightly jobs | `SOCRATA_APP_TOKEN` | `(empty — unauthenticated, throttled)` | Essential |
| Stripe (external) | Checkout, subscriptions, webhook, Customer Portal | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | `sk_test_…` / `whsec_…` (Stripe CLI) | Essential |
| Report link signing | HMAC for report download tokens | `REPORT_SIGNING_KEY` | `local-dev-signing-key` | Essential |
| Azure Communication Services Email | Report delivery, Watchdog alerts, Local Law reminders, opt-in confirmations | `ACS_CONNECTION_STRING`, `ACS_EMAIL_SENDER` | `(empty → log-only fallback)` / `alerts@parcelscrub.test` | Enhancement |
| Cloudflare (external) | Edge cache + purge-by-URL after deltas | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID` | `(empty → skip purge)` | Enhancement |
| RapidAPI / Apify (external) | Dev API marketplace proxy validation | `RAPIDAPI_PROXY_SECRET` | `(empty → direct keys only)` | Enhancement |
| Application Insights + Log Analytics | Telemetry for API and jobs | `APPLICATIONINSIGHTS_CONNECTION_STRING` | `(empty → console)` | Enhancement |
| Key Vault + Container Registry | Ingest secrets via managed identity; job image | `KEY_VAULT_URI` | `(empty → env vars)` | Enhancement |

### Azure Resources, SKUs & Rough Monthly Cost (East US 2, USD, steady state)

| Resource | SKU | Est. / month |
|----------|-----|--------------|
| Static Web Apps | Standard (custom domain, SLA, 100 GB bandwidth) | $9 |
| Cosmos DB for MongoDB vCore | M20/M25 to start, 128–256 GB, no HA (free tier for dev; temporary M30/M40 during backfill) | ~$100–$200 |
| Storage account (Blob) | StorageV2, LRS, Hot (reports/sitemaps) + Cool (raw after 30 d), ~150 GB | $4–$10 |
| Container Apps Jobs | Consumption, 2 vCPU / 4 GiB; ~24 delta + 1 nightly runs/day (mostly within free grant) | $5–$25 |
| Container Registry | Basic | $5 |
| Communication Services Email | Pay-as-you-go (~20k emails) | $2–$5 |
| Application Insights / Log Analytics | Pay-as-you-go, 1 GB/day cap | $5–$15 |
| Key Vault | Standard | ~$1 |
| Cloudflare | Free plan | $0 |
| **Total** | | **≈ $250–$340 / mo** (+ Stripe 2.9% + 30¢, RapidAPI 20% fee) |

One-time backfill: ≈ $30–$60 (M40 for ~3 days + job compute + Socrata egress-free downloads).

---

## 6. Prerequisites

### Run

| Tool | Service(s) | Installed | Version |
|------|-----------|-----------|---------|
| Node.js (22 LTS) | * | ✅ | v22.23.2 |
| npm | * | ✅ | 10.9.8 |
| Azure Functions Core Tools v4 | api | ✅ | 4.15.2 |
| Static Web Apps CLI | web, api | ✅ | 2.0.10 |
| Azure CLI | api, ingest | ✅ | 2.91.0 |
| Azure Developer CLI | web, api, ingest | ❓ | — |
| Stripe CLI (webhook forwarding) | api | ❓ | — |
| Git | * | ✅ | 2.55.0 |

### Debug

| Tool | Service(s) | Installed | Version |
|------|-----------|-----------|---------|
| Docker | api, ingest (MongoDB 7 + Azurite emulators) | ✅ | 29.9.2 |
| Docker Compose | api, ingest | ✅ | v5.6.1 |
| VS Code: Azure Functions (`ms-azuretools.vscode-azurefunctions`) | api | ✅ | — |
| VS Code: Azure Static Web Apps (`ms-azuretools.vscode-azurestaticwebapps`) | web, api | ❓ | — |
| VS Code: Container Tools (`ms-azuretools.vscode-containers`) | ingest | ✅ | — |
| mongosh | api, ingest | ❓ | — |

> Before you continue, confirm that every ❓ tool is installed.

---

## 7. Design System & UI

**Component Library**: Fluent UI v9
**Style Direction**: An authoritative public-records due-diligence console. Ink-navy chrome with a warm "signal amber" for alerts and CTAs, dense scannable tables, compact 6px radii, and red reserved for SWO/vacate danger states. It should feel like a title-insurance report, not a startup landing page.
**Typography**: Inter, Segoe UI Variable, system-ui

### Color Palette

| Token | Hex | Usage |
|-------|-----|-------|
| `primary` | `#1B365D` | Navy brand: header bar, primary "Get the $49 Dossier" buttons, links, active nav |
| `accent` | `#E09F1F` | Signal amber: Title Alert callouts, Local Law "due soon" badges, Watchdog highlights |
| `surface` | `#F5F6F8` | Page background behind building profile and scorecard cards |
| `text` | `#14202E` | Addresses, table rows, violation descriptions |
| `muted` | `#5E6B7A` | BIN/BBL captions, "as of" timestamps, masked teaser values |
| `border` | `#D9DEE5` | Scorecard tile borders, table dividers, search input outline |

### Pages

| Page | Route | Purpose | Layout |
|------|-------|---------|--------|
| Search | `/` | Address / BIN / violation-number search with recent high-risk buildings | `header + hero + card-list + footer` |
| Building | `/building/{bin}` | Building profile, risk scorecard, Local Law badges, masked log, Title Alert + $49 Dossier CTA, Monitor capture | `header + main + kpi-row + split(table\|actions) + tabs + footer` |
| Violation | `/issue/{violation-id}` | Plain-English violation explanation, hearing/penalty status, cure steps, $19–$39 Resolution Dossier CTA | `header + main + two-column(main+actions) + list + footer` |
| Local Law Guide | `/issue/local-law/{law}` | LL11/FISP, LL126, LL152, LL97 explainer with cycle deadlines and compliance checklist | `header + hero + table + list + footer` |
| Watchdog | `/watchdog` | Monitoring plans pricing (Single / Pro / Portfolio) and what alerts cover | `header + hero + grid + table + footer` |
| Checkout Success | `/checkout/success` | Post-purchase receipt with signed report download links (PDF/CSV/JSON) | `header + main + card-list + action-bar + footer` |
| Developers | `/developers` | Developer API tiers, endpoint reference, key status | `header + hero + grid + table + footer` |
| Legal | `/legal/{doc}` | Terms, privacy, data-source disclaimer | `header + tabs + main + footer` |

### Sample Content

```
Search — recent high-risk buildings:
| Address                         | BIN     | Borough   | Signal                               |
| 1418 Bedford Ave, Brooklyn 11216| 3031427 | Brooklyn  | Partial SWO · $18,750 unpaid ECB     |
| 247 W 145th St, New York 10030  | 1060318 | Manhattan | FISP UNSAFE · 11 open DOB violations |
| 31-22 Steinway St, Astoria 11103| 4009812 | Queens    | HPD vacate order (2026-11-02)        |
| 1650 Grand Concourse, Bronx 10457| 2008436 | Bronx    | 42 open HPD (9 Class C)              |
Search placeholder: "Address, BIN, or violation # (e.g. 1418 Bedford Ave · 3031427 · 35912345X)"

Building — 1418 Bedford Ave, Brooklyn NY 11216 (AKA 1416-1420 Bedford Ave)
BIN 3031427 · BBL 3-01234-0056 · Block 1234 / Lot 56 · Built 1931 · 6 floors · 42 units · D1 Elevator Apt · Crown Heights North Historic District · CO on file (1932)
Red banner: PARTIAL STOP WORK ORDER — issued 2026-10-14 (facade work, scaffold unsafe)
Scorecard: Open DOB violations 7 · Unresolved OATH/ECB 3 ($18,750 unpaid) · Open permits 4 · HPD open 23 (Class C 5)
Local Law badges: LL11/FISP Cycle 10B — UNSAFE filed 2025-03-02 (red) · LL126 — Not applicable · LL152 — Due 2027-12-31 (CD 8) (amber) · LL97 — Covered, est. 2030 penalty $41,600 (amber)
Title Alert: "3 unpaid ECB penalties ($18,750) and an active SWO commonly surface at closing."
Masked log (teaser):
| Date       | Source  | Record       | Description                              | Status    | Amount   |
| 2026-11-18 | OATH/ECB| 3591•••••X   | Failure to maintain exterior wall (§28-302.1) | Default | $10,000 |
| 2026-10-14 | DOB     | V*1014••••   | Stop work order — unsafe scaffold         | Active    | —        |
| 2026-09-02 | DOB NOW | B00•••••-I1  | Alteration Type 2 — facade repair         | Issued    | —        |
| 2026-07-22 | HPD     | 168•••••     | Class C — no heat / hot water             | Open      | —        |
| 2026-05-10 | DOB     | 34•••••      | Complaint: falling debris from facade     | Inspected | —        |
CO tab: empty ("No Certificates of Occupancy after 1932 on file")

Violation — ECB 35912345X at 1418 Bedford Ave
Infraction: AC §28-302.1 Failure to maintain exterior building wall · Issued 2026-11-18 · Hearing 2027-01-12 (OATH Brooklyn) · Result: Default · Penalty $10,000 · Balance due $10,000
Plain English: "The city found the facade unsafe or poorly maintained. Penalties grow if not cured; unpaid balances can become judgments."
Cure steps: Hire QEWI → file FISP amended report → complete repairs under permit → file AEU2 Certificate of Correction → pay or contest penalty
Dossier tiers: $19 Basic · $29 With hearing history · $39 With lien & SWO analysis (recommended)

Local Law Guide — LL11 / FISP:
| Sub-cycle | Block ending | Filing window                 |
| 10A       | 4, 5, 6, 9   | 2025-02-21 → 2027-02-21        |
| 10B       | 1, 2, 3      | 2026-02-21 → 2028-02-21        |
| 10C       | 0, 7, 8      | 2027-02-21 → 2029-02-21        |
Statuses: SAFE · SWARMP (repair within 5 yrs) · UNSAFE (repair now, sidewalk shed). Late filing $1,000/mo.

Watchdog plans:
| Plan      | Price   | Buildings | Includes                                     |
| Single    | $29/mo  | 1 BIN     | Daily diff alerts, Local Law 60/30-day reminders |
| Pro       | $99/mo  | 10 BINs   | + weekly digest, CSV export                  |
| Portfolio | $249/mo | 50 BINs   | + portfolio dashboard email, priority support |
Order bump: "Add Watchdog Single — first 30 days free"

Checkout Success — order PS-2026-118204:
Building Dossier · 1418 Bedford Ave (BIN 3031427) · $49.00 · paid 2026-12-04 · emailed to k•••@hollisrealty.com
Downloads: Dossier PDF (24 pages, 1.8 MB) · Records CSV (186 rows) · Records JSON · links expire 2027-01-03
State: report rendering (loading skeleton for PDF card)

Developers — tiers:
| Tier    | Price   | Requests/mo | Rate      |
| Starter | $49/mo  | 10,000      | 10/min    |
| Growth  | $199/mo | 100,000     | 60/min    |
| Scale   | $499/mo | 500,000     | 300/min   |
Endpoints: GET /api/v1/buildings/{bin} · /violations · /permits · /local-laws · GET /api/v1/search?q= · GET /api/v1/issues/{id}
Key status panel: error ("Couldn't verify key ps_live_•••9f2c — retry")

Legal — tabs: Terms of Service · Privacy Policy · Data Sources & Disclaimer ("Public records from NYC Open Data as of 2026-12-04; not legal advice.")
```

---

## 8. Project Structure

```
parcelscrub/
├── .azure/project-plan.md
├── .env.example
├── .gitignore
├── package.json                      ← npm workspaces: web, api, ingest, shared
├── docker-compose.yml                ← mongo:7, azurite
├── staticwebapp.config.json → web/public/staticwebapp.config.json
├── shared/                           ← @parcelscrub/shared
│   ├── types/{entities.ts, api.ts}   ← Building, BinSummary, Violation, ErrorCode…
│   ├── schemas/validation.ts         ← Zod: checkout, watch preview, search, v1 query
│   └── domain/{scorecard.ts, titleAlert.ts, localLaw.ts, mask.ts, slug.ts}
├── web/                              ← React + Vite + Fluent UI v9
│   ├── index.html                    ← <!--ps:head--> and <!--ps:data--> injection markers
│   ├── public/{staticwebapp.config.json, robots.txt}
│   └── src/{main.tsx, routes.tsx, api/client.ts, hooks/useInitialData.ts,
│            pages/{Search,Building,Violation,LocalLawGuide,Watchdog,CheckoutSuccess,Developers,Legal}.tsx,
│            components/{Scorecard,LocalLawBadges,TeaserLog,TitleAlert,DossierCta,MonitorCapture}.tsx}
├── api/                              ← SWA managed Functions (Node 22, v4)
│   ├── host.json, local.settings.json, package.json, tsconfig.json
│   ├── src/functions/                ← one handler per file (render*, buildings*, search, issues*, sitemaps,
│   │                                   checkout, stripeWebhook, reports, watchPreview, portal, v1*, health)
│   ├── src/services/{interfaces/, config.ts, registry.ts, mongo.ts, blob.ts, stripe.ts, email.ts,
│   │                 pdf/{BuildingDossier.tsx, ViolationDossier.tsx}, signing.ts, quota.ts, renderer.ts}
│   ├── src/{errors/, middleware/}
│   └── tests/{fixtures/, mocks/, services/, functions/, validation/}
└── ingest/                           ← Container Apps Jobs image
    ├── Dockerfile
    ├── src/{cli.ts, registry/datasets.ts, socrata/{bulk.ts, soda.ts}, normalize/<dataset>.ts,
    │        jobs/{backfill.ts, delta.ts, nightly.ts}, summaries/recompute.ts, sitemaps/build.ts,
    │        watchdog/{diff.ts, alerts.ts, reminders.ts}, pad/resolveBin.ts, cdn/purge.ts}
    └── tests/{fixtures/<datasetId>.sample.csv, normalize/, summaries/, watchdog/}
```

---

## 9. Route Definitions

| # | Method | Path | Description | Request Body | Response Body | Status Codes |
|---|--------|------|-------------|-------------|--------------|-------------|
| 1 | GET | `/api/health` | Health check (Mongo, Blob ping) | — | `{ status, services }` | 200, 503 |
| 2 | GET | `/building/{bin}` → `/api/render/building/{bin}` | SSR-lite HTML: meta, canonical, JSON-LD, `__INITIAL_DATA__`; `max-age=86400` | — | `text/html` | 200, 301 (slug fix), 404 |
| 3 | GET | `/issue/{violationId}` → `/api/render/issue/{violationId}` | SSR-lite violation page (also `/issue/code/{code}`, `/issue/local-law/{law}`) | — | `text/html` | 200, 404 |
| 4 | GET | `/sitemap.xml`, `/sitemaps/{name}.xml.gz` → `/api/sitemaps/{name}` | Sitemap index + shards streamed from Blob | — | `application/xml` | 200, 404 |
| 5 | GET | `/api/buildings/{bin}` | Building profile + masked summary (SPA navigation) | — | `{ building, summary, teaser[] }` | 200, 404 |
| 6 | GET | `/api/search?q=` | Address / BIN / BBL / violation-number lookup | — | `{ results: [{ type, bin?, violationId?, label }] }` | 200, 422 |
| 7 | GET | `/api/issues/{violationId}` | Violation detail + plain-English code info | — | `{ violation, code, building }` | 200, 404 |
| 8 | GET | `/api/codes/{code}` | Violation code / Local Law guide content | — | `{ code, plainEnglish, cure[], tiers }` | 200, 404 |
| 9 | POST | `/api/checkout` | Create Stripe Checkout Session (building / violation dossier, Watchdog plan, dev API tier; optional order bump) | `{ kind, bin?, violationId?, plan?, tier?, watchdogBump?, email? }` | `{ url }` | 200, 404, 422 |
| 10 | POST | `/api/stripe/webhook` | Stripe events → orders, reports, subscriptions, API keys (idempotent) | raw Stripe event | `{ received: true }` | 200, 400 |
| 11 | GET | `/api/orders/{sessionId}` | Success-page polling: order + report readiness | — | `{ order, report: { status, links? } }` | 200, 404 |
| 12 | GET | `/api/reports/{token}/{format}` | Signed download (pdf / csv / json) streamed from Blob | — | file stream | 200, 403, 410 |
| 13 | POST | `/api/reports/resend` | Re-send report links to purchase email | `{ email, orderId }` | `{ sent: true }` | 202, 404, 422 |
| 14 | POST | `/api/watch/preview` | Free alert-preview email capture (double opt-in) | `{ email, bin }` | `{ pending: true }` | 202, 409, 422 |
| 15 | GET | `/api/watch/confirm/{token}` · `/api/watch/unsubscribe/{token}` | Confirm opt-in / unsubscribe | — | redirect | 302, 404 |
| 16 | POST | `/api/portal` | Stripe Customer Portal session (magic link emailed to customer) | `{ email }` | `{ sent: true }` | 202, 422 |
| 17 | GET | `/api/v1/buildings/{bin}` | Dev API: full building profile + summary (metered) | — | `{ data, meta }` | 200, 401, 404, 429 |
| 18 | GET | `/api/v1/buildings/{bin}/violations` | Dev API: paged violations (`source`, `status`, `since`) | — | `{ data[], next }` | 200, 401, 404, 429 |
| 19 | GET | `/api/v1/buildings/{bin}/permits` | Dev API: paged permits/jobs | — | `{ data[], next }` | 200, 401, 404, 429 |
| 20 | GET | `/api/v1/buildings/{bin}/local-laws` | Dev API: LL11/126/152/97 status | — | `{ data }` | 200, 401, 404, 429 |
| 21 | GET | `/api/v1/search?q=` | Dev API: lookup | — | `{ data[] }` | 200, 401, 422, 429 |
| 22 | GET | `/api/v1/issues/{violationId}` | Dev API: violation detail | — | `{ data }` | 200, 401, 404, 429 |
| 23 | GET | `/api/v1/usage` | Dev API: current-period usage for the calling key | — | `{ tier, used, quota, resetsAt }` | 200, 401 |
| 24 | GET | `/api/v1/openapi.json` | OpenAPI 3.1 spec (RapidAPI / Apify import) | — | OpenAPI JSON | 200 |

Errors use `{ "error": { "code", "message", "details" } }` (`VALIDATION_ERROR` 422, `BAD_REQUEST` 400, `NOT_FOUND` 404, `FORBIDDEN` 403, `RATE_LIMITED` 429, `INTERNAL_ERROR` 500).

---

## 10. Next Steps

1. Run **azure-project-scaffold** to execute this plan
2. Run **azure-project-integrate** to wire the frontend to live data, smoke-test the backend, and create the migrations
3. Run **azure-debug-plan** → **azure-debug-generate** for Docker emulators and VS Code debugging
4. Run the **azure-deploy** agent when ready; it uses **azure-app-onboard** for architecture, cost estimation, IaC generation, provisioning, and health verification
