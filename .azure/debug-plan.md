---
status: Implemented
executionMode: auto
created: 2026-12-04
platform: Windows (PowerShell default shell)
---

# parcelscrub — Local Debugging Plan

**Status**: Implemented (2026-12-04; validated end-to-end — see generator summary)
**Deviation**: `stripe-listen.mjs` passes `--all-snapshot` by default (Stripe CLI 1.56 requires an explicit event selection; falls back on older CLIs).
**Execution Mode**: auto
**Target artifacts**: `.vscode/launch.json`, `.vscode/tasks.json`, `.vscode/extensions.json`, `scripts/dev/*.mjs`, `api/http/local.http`

---

## 1. Workspace inventory

| Component | Path | Runtime / framework | Local port | Build output (source maps) | How it runs locally |
|---|---|---|---|---|---|
| shared | `shared/` | TS library (Zod, domain logic) | — | compiled *into* api/ingest `dist/` (`rootDir: ".."`) | via relative imports; web uses `@shared` Vite alias |
| web | `web/` | React 18 + Vite 6 SPA | 5173 (proxy `/api` → 7071) | Vite dev server (in-memory, source maps on) | `npm run dev -w web` (or spawned by `swa start`) |
| api | `api/` | SWA managed Azure Functions, Node 22, TS, v4 model, HTTP only | 7071 (`routePrefix: api`) | `api/dist/api/src/**/*.js`, `api/dist/shared/**/*.js` (`sourceMap: true`) | `npm --prefix api start` → prestart clean+build → `func start` |
| ingest | `ingest/` | Node 22 TS CLI (Container Apps Job) | — | `ingest/dist/ingest/src/cli.js` (+ `dist/shared`) | `node --env-file=.env ingest/dist/ingest/src/cli.js <cmd>` |
| SWA emulator | `swa-cli.config.json` (`parcelscrub`) | SWA CLI | 4280 | — | `swa start parcelscrub` — runs `npm run dev` in `web/`, proxies to Vite :5173 and Functions :7071; applies `web/public/staticwebapp.config.json` rewrites (`/building/*`, `/issue/*` → render functions; `/sitemap*` → sitemaps) |
| tests | `api/tests/` (vitest 2) | vitest | — | — | `npm test` (all workspaces, `--passWithNoTests`) |
| smoke | `scripts/smoke-api.mjs` | Node | — | — | `npm run smoke [baseUrl] [bin] [violationId]` |

Tooling detected on this machine: Node v22.23.2, Azure Functions Core Tools (`func.exe`), SWA CLI (global `swa`), Docker Desktop, vitest hoisted at `node_modules/vitest/vitest.mjs`. Stripe CLI installed via WinGet at `%LOCALAPPDATA%\Microsoft\WinGet\Packages\Stripe.StripeCli_Microsoft.Winget.Source_8wekyb3d8bbwe\stripe.exe` — **not on PATH in already-open shells**, so scripts must fall back to that absolute path.

No existing `.vscode/` folder; nothing to merge. `.vscode/` is not git-ignored (generated files are safe to commit — they must contain no secrets).

## 2. Azure dependencies → local substitutes

| Azure service | Used by | Local substitute | Connection (already configured) |
|---|---|---|---|
| Cosmos DB for MongoDB vCore | api, ingest | `mongo:7` single-node replica set `rs0` (docker compose, healthcheck initiates RS) | `mongodb://localhost:27017/parcelscrub?directConnection=true` |
| Blob Storage (raw/, reports/, sitemaps/) + `AzureWebJobsStorage` | api, ingest, Functions host | Azurite (docker compose, :10000-10002) | `UseDevelopmentStorage=true` |
| Azure Communication Services Email | api, ingest | **log-only fallback** (empty `ACS_CONNECTION_STRING`) | none needed |
| Stripe (external) | api | Stripe **test mode** + `stripe listen` forwarding to `localhost:7071/api/stripe/webhook` | `STRIPE_SECRET_KEY` (sk_test) in `api/local.settings.json`; webhook secret injected at runtime (§4) |
| Static Web Apps routing | web + api | SWA CLI emulator :4280 | `swa-cli.config.json` |
| Cloudflare purge, RapidAPI, App Insights, Key Vault | api/ingest | skipped (empty values → no-op) | none |

Config sources: api reads `api/local.settings.json` (git-ignored, exists); ingest reads root `.env` (git-ignored, exists). Both select emulators via `AZURE_FUNCTIONS_ENVIRONMENT` / `INGEST_ENVIRONMENT = Development`.

## 3. Secrets policy (hard requirements for the generator)

- Never write a key/secret value into any generated file, task command line, launch config, or terminal output.
- The Stripe secret key is read at runtime from `api/local.settings.json` (`Values.STRIPE_SECRET_KEY`) by Node helper scripts and passed to the Stripe CLI via the **`STRIPE_API_KEY` environment variable** (equivalent to `--api-key`, but keeps the key out of the VS Code task echo line and the process list).
- Helpers refuse to run Stripe commands unless the key starts with `sk_test_` (or `rk_test_`).
- `stripe listen` output is piped through a redaction filter: `whsec_[A-Za-z0-9]+` → `whsec_***`, `(sk|rk)_(test|live)_[A-Za-z0-9]+` → `$1_$2_***`.
- The listen secret is held only in the child process environment of the func host; it is never written to `local.settings.json` or disk.

## 4. Stripe webhook-secret injection design

Problem: `stripe listen --print-secret` returns a secret that differs from `STRIPE_WEBHOOK_SECRET` in `api/local.settings.json`, so forwarded events would fail signature verification. Func Core Tools gives process env vars precedence over `local.settings.json` `Values`.

Solution — `scripts/dev/func-start.mjs` (the "func: start" task runs this instead of `npm --prefix api start` directly):
1. Read `api/local.settings.json`; get `STRIPE_SECRET_KEY`.
2. Resolve Stripe CLI (`scripts/dev/stripe-common.mjs`): `where stripe` → else WinGet absolute path above → else `null`.
3. If key is a test key and CLI found: `execFileSync(stripe, ['listen', '--print-secret'], { env: {...process.env, STRIPE_API_KEY: key}, stdio: ['ignore','pipe','pipe'] })`, trim, validate `/^whsec_/`, set `env.STRIPE_WEBHOOK_SECRET`. Print only `Injected STRIPE_WEBHOOK_SECRET from stripe listen (whsec_***)`.
   Otherwise print a warning (`Stripe CLI/test key unavailable — using STRIPE_WEBHOOK_SECRET from local.settings.json`) and continue (non-fatal).
4. Set `env.languageWorkers__node__arguments = '--inspect=9229'` (Node worker debug port) unless already set; allow `--no-inspect` flag to skip.
5. Spawn `npm --prefix api start` (`shell: true` on Windows) with `stdio: 'inherit'` and the augmented env; forward exit code; forward SIGINT/SIGTERM to the child.

The listen secret is stable per account+device, so the separately running `stripe listen` task (§6) signs with the same secret.

## 5. `.vscode/tasks.json`

All tasks `"options": { "cwd": "${workspaceFolder}" }`. Do not use `&&` in commands (PowerShell 5.1 default shell) — chain with `dependsOn` + `dependsOrder: "sequence"`.

| Label | Type / command | Background? | Problem matcher / readiness | dependsOn |
|---|---|---|---|---|
| `emulators: up` | `docker compose up -d --wait mongo azurite` | no | `[]` (exits after mongo healthcheck = PRIMARY) | — |
| `emulators: down` | `docker compose stop mongo azurite` | no | `[]` | — |
| `shared: build` | `npm run build -w shared` | no | `$tsc` | — |
| `ingest: build` | `npm run build -w ingest` | no | `$tsc` with `fileLocation: ["relative", "${workspaceFolder}/ingest"]` | — |
| `db: migrate` | `npm run migrate` | no | `[]` | `emulators: up`, `ingest: build` (sequence) |
| `func: start` | `node scripts/dev/func-start.mjs` | **yes** | custom background matcher (below) | `emulators: up` |
| `web: vite` | `npm run dev -w web` | yes | begins `VITE v`, ends `(ready in|Local:\s+http://localhost:5173)` | — |
| `swa: start` | `swa start parcelscrub` | yes | begins `Welcome to Azure Static Web Apps CLI`, ends `Azure Static Web Apps emulator started at` | — (SWA spawns Vite via `run`; Functions are external at :7071) |
| `stripe: listen` | `node scripts/dev/stripe-listen.mjs` | yes | begins `Getting ready|Checking for new versions`, ends `Ready!` | — |
| `stripe: trigger checkout.session.completed` | `node scripts/dev/stripe-trigger.mjs checkout.session.completed` | no | `[]` | — |
| `smoke: api (:7071)` | `npm run smoke` | no | `[]` | — |
| `smoke: swa (:4280)` | `npm run smoke -- http://localhost:4280` | no | `[]` | — |
| `test: all` | `npm test` | no | `[]`; `group: { kind: "test", isDefault: true }` | — |
| `dev: full stack` | (compound) | — | — | `db: migrate` → then parallel group `dev: services` |
| `dev: services` | (compound, parallel) | — | — | `func: start`, `stripe: listen`, `swa: start` |

`func: start` background problem matcher (owner `func`):
```jsonc
{
  "owner": "func",
  "fileLocation": ["relative", "${workspaceFolder}/api"],
  "pattern": { "regexp": "^(.*)\\((\\d+),(\\d+)\\):\\s+(error|warning)\\s+(TS\\d+):\\s+(.*)$", "file": 1, "line": 2, "column": 3, "severity": 4, "code": 5, "message": 6 },
  "background": {
    "activeBegins": true,
    "beginsPattern": "^.*(Injected STRIPE_WEBHOOK_SECRET|Stripe CLI/test key unavailable|Job host stopped|signaling restart).*$",
    "endsPattern": "^.*(Host lock lease acquired by instance ID|Worker process started and initialized|For detailed output, run func with --verbose flag).*$"
  }
}
```
`dev: full stack` uses `dependsOrder: "sequence"` over `["db: migrate", "dev: services"]`; `dev: services` uses `dependsOrder: "parallel"`. All background tasks: `"isBackground": true`, `"presentation": { "panel": "dedicated", "group": "dev" }`.

## 6. Helper scripts (`scripts/dev/`, ESM `.mjs`, no dependencies)

| File | Purpose |
|---|---|
| `stripe-common.mjs` | `readLocalSettings()`, `getStripeTestKey()` (validates `sk_test_`/`rk_test_`, returns `null` otherwise), `resolveStripeExe()` (PATH via `where`, then `%LOCALAPPDATA%\Microsoft\WinGet\Packages\Stripe.StripeCli_Microsoft.Winget.Source_8wekyb3d8bbwe\stripe.exe`), `redact(line)` |
| `func-start.mjs` | §4 |
| `stripe-listen.mjs` | Spawns `stripe listen --forward-to localhost:7071/api/stripe/webhook` with `STRIPE_API_KEY` env; pipes stdout/stderr line-by-line through `redact()`; exits non-zero with a clear message if CLI/test key missing |
| `stripe-trigger.mjs` | `stripe trigger <event>` with `STRIPE_API_KEY` env, redacted output |

Optional root `package.json` scripts: `"dev:func": "node scripts/dev/func-start.mjs"`, `"dev:stripe": "node scripts/dev/stripe-listen.mjs"`.

## 7. `.vscode/launch.json`

Common Node settings: `"skipFiles": ["<node_internals>/**"]`, `"sourceMaps": true`, `"resolveSourceMapLocations": ["${workspaceFolder}/**", "!**/node_modules/**"]`.

| Name | Type / request | Key settings | preLaunchTask |
|---|---|---|---|
| `API: Start & Attach (Functions :9229)` | `node` / `attach` | `port: 9229`, `restart: true`, `outFiles: ["${workspaceFolder}/api/dist/**/*.js"]` | `func: start` |
| `API: Attach only (:9229)` | `node` / `attach` | same as above | — |
| `Web: Edge via SWA (:4280)` | `msedge` / `launch` | `url: http://localhost:4280`, `webRoot: ${workspaceFolder}/web` | `swa: start` |
| `Web: Edge via SWA (no task)` | `msedge` / `launch` | same | — |
| `Web: Edge via Vite (:5173)` | `msedge` / `launch` | `url: http://localhost:5173`, `webRoot: ${workspaceFolder}/web` | `web: vite` |
| `Web: Chrome via SWA (:4280)` | `chrome` / `launch` | `url: http://localhost:4280`, `webRoot: ${workspaceFolder}/web` | `swa: start` |
| `Ingest: CLI (pick command)` | `node` / `launch` | `program: ${workspaceFolder}/ingest/dist/ingest/src/cli.js`, `runtimeArgs: ["--env-file=${workspaceFolder}/.env"]`, `args: "${input:ingestCommand}"` (string form, tokenized), `console: integratedTerminal`, `cwd: ${workspaceFolder}`, `outFiles: ["${workspaceFolder}/ingest/dist/**/*.js"]` | `ingest: build` (task should depend on `emulators: up`, i.e. define `ingest: build (with emulators)` = sequence `emulators: up` → `ingest: build`) |
| `Vitest: current file` | `node` / `launch` | `program: ${workspaceFolder}/node_modules/vitest/vitest.mjs`, `args: ["run", "${file}", "--root", "${workspaceFolder}/api", "--no-file-parallelism"]`, `cwd: ${workspaceFolder}`, `autoAttachChildProcesses: true`, `smartStep: true`, `console: integratedTerminal` | — |
| `Vitest: api (all)` | `node` / `launch` | as above with `args: ["run", "--root", "${workspaceFolder}/api", "--no-file-parallelism"]` | — |
| `Smoke: API (:7071)` | `node` / `launch` | `program: ${workspaceFolder}/scripts/smoke-api.mjs`, `args: ["http://localhost:7071"]`, `console: integratedTerminal` | — |

Note for `Vitest: current file`: use the absolute `${file}`, not `${relativeFile}`. `${relativeFile}` is relative to the workspace root, but `--root` points at `api/`, so a relative path would not match the file.

Inputs:
```jsonc
{ "id": "ingestCommand", "type": "pickString", "description": "ingest CLI command",
  "options": ["datasets", "migrate status", "migrate", "ensure-indexes", "backfill reference", "pull 5zhs-2jue --limit 100", "delta", "recompute", "sitemaps", "nightly", "--help"],
  "default": "datasets" }
```

### Compound
```jsonc
{
  "name": "Full stack (emulators + API + SWA + Stripe + Edge)",
  "configurations": ["API: Attach only (:9229)", "Web: Edge via SWA (no task)"],
  "preLaunchTask": "dev: full stack",
  "stopAll": true
}
```
Compound members intentionally carry no `preLaunchTask` (avoids "task already active" prompts); the compound's `dev: full stack` starts compose → migrate → func(+stripe secret injection, `--inspect=9229`) ∥ stripe listen ∥ swa(+vite).

## 8. `.vscode/extensions.json`

Recommendations: `ms-azuretools.vscode-azurefunctions`, `ms-azuretools.vscode-azurestaticwebapps`, `ms-azuretools.vscode-docker`, `vitest.explorer`, `humao.rest-client`, `stripe.vscode-stripe`, `mongodb.mongodb-vscode`.

## 9. API testing

1. **Smoke** (reuse): `smoke: api (:7071)` / `smoke: swa (:4280)` tasks and the `Smoke: API (:7071)` launch config (debuggable).
2. **`api/http/local.http`** (REST Client), variables `@api = http://localhost:7071/api`, `@swa = http://localhost:4280`, `@bin = 1000000`, `@vio = ecb-00000000X`. Requests:
   - `GET {{api}}/health`
   - `GET {{api}}/search?q=5%20avenue&limit=5`, `GET {{api}}/buildings/{{bin}}`, `GET {{api}}/buildings/high-risk`, `GET {{api}}/issues/{{vio}}`, `GET {{api}}/codes/ll11`
   - `GET {{swa}}/building/{{bin}}/x` and `GET {{swa}}/issue/{{vio}}` (exercise SWA rewrites → render functions), `GET {{swa}}/sitemap.xml`
   - `POST {{api}}/checkout` `{ "kind": "building", "bin": "{{bin}}" }`
   - `POST {{api}}/watch/preview` `{ "email": "dev@example.com", "bin": "{{bin}}" }` (email goes to log-only fallback)
   - `POST {{api}}/reports/resend`, `POST {{api}}/portal`
   - `GET {{api}}/v1/openapi.json`, `GET {{api}}/v1/buildings/{{bin}}` with `X-API-Key: {{$dotenv API_KEY}}` placeholder comment (no real key)
   - Comment: webhook flow is tested via `stripe: trigger checkout.session.completed`, not hand-crafted requests (signature required).
   - The `.funcignore` should exclude `http/` (add line if missing) so it is not deployed.
3. **Unit tests**: `npm test` task; `Vitest:` launch configs.

## 10. Typical workflows

- **Full stack**: Run and Debug → "Full stack" → Edge opens http://localhost:4280; breakpoints in `api/src/**` (via source maps) and `web/src/**`.
- **Webhook debugging**: Full stack running → breakpoint in `api/src/functions/stripeWebhook.ts` → run task `stripe: trigger checkout.session.completed` (or complete a test checkout with card 4242…).
- **Ingest**: `Ingest: CLI (pick command)` → e.g. `pull 5zhs-2jue --limit 100`.
- **Data reset**: `docker compose down -v` (manual; destroys mongo/azurite volumes) → `db: migrate`.

## 11. Risks / notes

| Risk | Mitigation |
|---|---|
| Port 9229 already in use (other Node debug session) | `func-start.mjs` honors existing `languageWorkers__node__arguments`; document changing both script and launch port |
| `swa start` spawns Vite; a separately running `web: vite` would push the second Vite to :5174 (`strictPort: false`) | Full stack never starts `web: vite`; use Vite-only config standalone |
| Stripe CLI not logged in / no network | `--api-key` via `STRIPE_API_KEY` needs no login; on failure func still starts with the local.settings secret (webhooks then fail signature — warned) |
| Docker Desktop not running | `emulators: up` fails fast with a clear docker error |
| `prestart` runs clean+build on every func start (~seconds) | acceptable; no watch mode needed for this plan |
| `SWA_INDEX_HTML_URL` depends on Vite :5173 | render function falls back to `web/dist/index.html` if Vite is down |
