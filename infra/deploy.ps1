<#
.SYNOPSIS
  Provision (Bicep, subscription scope) and deploy parcelscrub to Azure production.

.DESCRIPTION
  1. az deployment sub create  infra/main.bicep  (every Azure resource comes from the template)
  2. az acr build              ingest/Dockerfile -> <acr>/parcelscrub-ingest:<tag>, then redeploy the template with that image
  3. npm run build             shared -> web -> api -> ingest
  4. api/  -> Flex Function App: dist/ + production node_modules installed in a STAGING COPY of api/
            (npm workspaces hoist deps to the repo root, so api/node_modules is not deployable as-is)
  5. web/  -> Static Web App (swa-cli.config.json 'parcelscrub-prod': static content only, no managed api)
  6. Migrations via the one-shot ingest-migrate Container Apps Job (no network change)
  7. Health check GET https://<swa>/api/health

  Secrets: REPORT-SIGNING-KEY is generated inside the ARM deployment (newGuid) and the Stripe placeholders are seeded
  ONLY when the secrets do not exist yet. Nothing secret is printed, written to disk or passed on a command line.
  The SWA deployment token is read into a process environment variable for the SWA CLI and cleared afterwards.

.EXAMPLE
  ./infra/deploy.ps1                # full deploy
  ./infra/deploy.ps1 -WhatIfOnly    # az deployment sub what-if only
  ./infra/deploy.ps1 -SkipInfra     # code only: api + web (+ migrations); no template deployment, no new ingest image
#>
[CmdletBinding()]
param(
  [string]$SubscriptionId = '82797522-6593-44bc-bf9b-98575fb0f2d6',
  [string]$Location = 'eastus2',
  [switch]$WhatIfOnly,
  [switch]$SkipInfra,
  [switch]$SkipIngestImage,
  [switch]$SkipApi,
  [switch]$SkipWeb,
  [switch]$SkipMigrations,
  [switch]$SkipBuild,
  [switch]$UseSharedMongo
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
# A new ingest image only reaches the jobs through a template deployment.
if ($SkipInfra) { $SkipIngestImage = [switch]$true }

$repoRoot = Split-Path -Parent $PSScriptRoot
$infraDir = $PSScriptRoot
$rg = 'rg-parcelscrub-prod-fba2'
$names = @{
  KeyVault     = 'kv-parcelscrub-prod-fba2'
  Registry     = 'crparcelscrubprodfba2'
  FunctionApp  = 'func-parcelscrub-prod-fba2'
  StaticWebApp = 'swa-parcelscrub-prod-fba2'
  MigrateJob   = 'ingest-migrate-prod-fba2'
  DeltaJob     = 'ingest-delta-prod-fba2'
  EmailService = 'email-parcelscrub-prod-fba2'
  MongoCluster = 'cosmos-parcelscrub-prod-fba2'
}
$emailDomain = 'parcelscrub.com'
# Not a secret; matches main.bicep cloudflareZoneId.
$cloudflareZoneId = 'd0e7150bd739bc6411d25d17165a2e1f'
$imageRepo = 'parcelscrub-ingest'
$jobsApiVersion = '2025-01-01'
$script:deploymentNames = New-Object System.Collections.Generic.List[string]

function Write-Step([string]$msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

function Invoke-CloudflarePurgeAfterWebDeploy {
  # Edge-cached SSR pages reference the previous build's hashed bundles, which swa deploy just removed (blank pages).
  # Waits out the API's 60 s template refresh first so the edge does not re-cache pages rendered from the old template.
  # Token: Zone → Cache Purge, from Key Vault; never printed. Failure only warns (purge by hand: Caching → Purge Everything).
  Write-Step "Cloudflare purge everything (zone $cloudflareZoneId) after web deploy"
  $ErrorActionPreference = 'Continue'
  $token = (& az keyvault secret show --vault-name $names.KeyVault --name CLOUDFLARE-API-TOKEN --subscription $SubscriptionId --query value -o tsv 2>$null)
  $ErrorActionPreference = 'Stop'
  if ($LASTEXITCODE -ne 0 -or -not $token) { Write-Warning 'CLOUDFLARE-API-TOKEN not readable — purge Cloudflare manually (Caching → Configuration → Purge Everything).'; return }
  Write-Host '  waiting 70 s for API instances to load the new index.html'
  Start-Sleep -Seconds 70
  try {
    $r = Invoke-RestMethod -Method Post -Uri "https://api.cloudflare.com/client/v4/zones/$cloudflareZoneId/purge_cache" `
      -Headers @{ Authorization = "Bearer $($token.Trim())" } -ContentType 'application/json' -Body '{"purge_everything":true}' -TimeoutSec 60
    if ($r.success) { Write-Host '  purged' } else { Write-Warning 'Cloudflare purge was not accepted — purge manually.' }
  } catch {
    Write-Warning "Cloudflare purge failed ($($_.Exception.Message)) — purge manually."
  } finally {
    $token = $null
  }
}

function Invoke-Az {
  # Runs az with the given args; throws on non-zero exit. Output is returned (never echo secrets through this).
  $ErrorActionPreference = 'Continue' # PS 5.1: az stderr warnings must not terminate when output is redirected
  $out = & az @args
  if ($LASTEXITCODE -ne 0) { throw "az $($args[0]) $($args[1]) failed (exit $LASTEXITCODE)" }
  return $out
}

function Test-ArmResource([string]$id, [string]$apiVersion) {
  $ErrorActionPreference = 'Continue' # PS 5.1: redirected native stderr must not terminate the script
  & az resource show --ids $id --api-version $apiVersion --subscription $SubscriptionId --query id -o tsv 2>$null | Out-Null
  return ($LASTEXITCODE -eq 0)
}

# ACS can only link a custom email domain whose Domain/SPF/DKIM/DKIM2 records have all verified.
function Test-EmailDomainVerified {
  $ErrorActionPreference = 'Continue'
  $id = "/subscriptions/$SubscriptionId/resourceGroups/$rg/providers/Microsoft.Communication/emailServices/$($names.EmailService)/domains/$emailDomain"
  $states = & az resource show --ids $id --api-version '2025-09-01' --query 'properties.verificationStates' -o json 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $states) { return $false }
  $s = $states | Out-String | ConvertFrom-Json
  return [bool]($s -and @(@('Domain', 'SPF', 'DKIM', 'DKIM2') | Where-Object { $s.$_.status -ne 'Verified' }).Count -eq 0)
}

# Re-applying the domain resource resets its verification states to NotStarted, so every deploy re-runs the
# (DNS-only, seconds-long) verification before linking and again afterwards. Returns $true once all four pass.
function Invoke-EmailDomainVerification {
  $ErrorActionPreference = 'Continue'
  $id = "/subscriptions/$SubscriptionId/resourceGroups/$rg/providers/Microsoft.Communication/emailServices/$($names.EmailService)/domains/$emailDomain"
  & az resource show --ids $id --api-version '2025-09-01' --query id -o tsv 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { return $false } # domain resource not created yet (first deploy)
  if (Test-EmailDomainVerified) { return $true }
  $body = New-TemporaryFile
  try {
    foreach ($t in 'Domain', 'SPF', 'DKIM', 'DKIM2') {
      [IO.File]::WriteAllText($body, "{`"verificationType`":`"$t`"}")
      & az rest --method post --url "https://management.azure.com$id/initiateVerification?api-version=2023-04-01" --body "@$body" -o none 2>$null
    }
  } finally { Remove-Item $body -Force -ErrorAction SilentlyContinue }
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep 10
    if (Test-EmailDomainVerified) { return $true }
  }
  Write-Warning "Email domain $emailDomain did not verify within 5 minutes (check its DNS records); mail falls back to the Azure-managed sender."
  return $false
}

function Get-CurrentIngestImage {
  $ErrorActionPreference = 'Continue'
  $jobId = "/subscriptions/$SubscriptionId/resourceGroups/$rg/providers/Microsoft.App/jobs/$($names.DeltaJob)"
  $img = & az resource show --ids $jobId --api-version $jobsApiVersion --query 'properties.template.containers[0].image' -o tsv 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $img -or $img -like 'mcr.microsoft.com/*') { return '' }
  return $img.Trim()
}

# A temporary scale-up (M25 during backfill) must survive redeploys; the scaler job returns it to M20.
function Get-CurrentCosmosTier {
  $ErrorActionPreference = 'Continue'
  $id = "/subscriptions/$SubscriptionId/resourceGroups/$rg/providers/Microsoft.DocumentDB/mongoClusters/$($names.MongoCluster)"
  $tier = & az resource show --ids $id --api-version '2025-09-01' --query 'properties.compute.tier' -o tsv 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $tier) { return 'M20' }
  return $tier.Trim()
}

function Get-CurrentMongoMode {
  $groupExists = Invoke-Az group exists --subscription $SubscriptionId --name $rg
  if ($groupExists -eq 'false') { return $true }
  if ($groupExists -ne 'true') { throw "Unable to determine whether resource group $rg exists." }
  $site = Invoke-Az resource list --subscription $SubscriptionId -g $rg --resource-type 'Microsoft.Web/sites' --query "[?name=='$($names.FunctionApp)'].name" -o tsv
  if (-not $site) { return $true }
  $hostName = Invoke-Az functionapp config appsettings list --subscription $SubscriptionId -g $rg -n $names.FunctionApp --query "[?name=='COSMOSDB_HOST'].value" -o tsv
  if (-not $hostName) { throw 'Existing Function App has no COSMOSDB_HOST; specify -UseSharedMongo explicitly.' }
  switch ($hostName.Trim()) {
    'cosmos-parcelscrub-prod-fba2.global.mongocluster.cosmos.azure.com' { return $false }
    'docdb-grailmetric.global.mongocluster.cosmos.azure.com' { return $true }
    default { throw "Unrecognized Function App COSMOSDB_HOST '$hostName'; specify -UseSharedMongo explicitly." }
  }
}

function Invoke-InfraDeployment([string]$containerImage) {
  $kvId = "/subscriptions/$SubscriptionId/resourceGroups/$rg/providers/Microsoft.KeyVault/vaults/$($names.KeyVault)"
  $seedSigning = -not (Test-ArmResource "$kvId/secrets/REPORT-SIGNING-KEY" '2024-11-01')
  $seedStripe = -not (Test-ArmResource "$kvId/secrets/STRIPE-SECRET-KEY" '2024-11-01')
  $useSocrata = Test-ArmResource "$kvId/secrets/SOCRATA-APP-TOKEN" '2024-11-01'
  $useCloudflare = Test-ArmResource "$kvId/secrets/CLOUDFLARE-API-TOKEN" '2024-11-01'
  $useMapsKey = Test-ArmResource "$kvId/secrets/GOOGLE-MAPS-EMBED-KEY" '2024-11-01'
  $useRapidApi = Test-ArmResource "$kvId/secrets/RAPIDAPI-PROXY-SECRET" '2024-11-01'
  $emailVerified = Invoke-EmailDomainVerification
  $cosmosTier = Get-CurrentCosmosTier

  $common = @(
    '--subscription', $SubscriptionId,
    '--location', $Location,
    '--template-file', (Join-Path $infraDir 'main.bicep'),
    '--parameters', "@$(Join-Path $infraDir 'main.parameters.json')",
    '--parameters',
    "deployerPrincipalId=$script:deployerId",
    "alertEmail=$script:alertEmail",
    "containerImage=$containerImage",
    "seedReportSigningKey=$($seedSigning.ToString().ToLower())",
    "seedStripePlaceholders=$($seedStripe.ToString().ToLower())",
    "useSocrataAppToken=$($useSocrata.ToString().ToLower())",
    "useCloudflareApiToken=$($useCloudflare.ToString().ToLower())",
    "useGoogleMapsEmbedKey=$($useMapsKey.ToString().ToLower())",
    "useRapidApiProxySecret=$($useRapidApi.ToString().ToLower())",
    "emailDomainVerified=$($emailVerified.ToString().ToLower())",
    "cosmosComputeTier=$cosmosTier",
    "useSharedMongo=$($script:useSharedMongo.ToString().ToLower())"
  )

  if ($WhatIfOnly) {
    Write-Step "what-if (seed REPORT-SIGNING-KEY=$seedSigning, seed Stripe placeholders=$seedStripe, image='$containerImage')"
    $raw = Invoke-Az deployment sub what-if @common --no-pretty-print -o json
    $result = ($raw | Out-String | ConvertFrom-Json)
    if ($result.status -ne 'Succeeded') { throw "what-if status: $($result.status) $($result.error | ConvertTo-Json -Depth 6 -Compress)" }
    $result.changes | Group-Object changeType | ForEach-Object { Write-Host ("  {0,-12} {1}" -f $_.Name, $_.Count) }
    $result.changes | Sort-Object resourceId | ForEach-Object {
      $rid = if ($_.resourceId -match '^/subscriptions/') { $_.resourceId -replace '^/subscriptions/[^/]+', '' } else { '(name resolved at deploy time) ' + ($_.unsupportedReason) }
      Write-Host ("  {0,-12} {1}" -f $_.changeType, $rid)
    }
    return $null
  }

  $name = "parcelscrub-prod-$(Get-Date -Format 'yyyyMMddHHmmss')"
  Write-Step "az deployment sub create --name $name (seed signing key=$seedSigning, seed Stripe placeholders=$seedStripe, Socrata token=$useSocrata, Cloudflare purge token=$useCloudflare, email domain verified=$emailVerified, Cosmos tier=$cosmosTier)"
  $json = Invoke-Az deployment sub create --name $name @common --query properties.outputs -o json
  $script:deploymentNames.Add($name)
  # The deployment just re-applied the domain resource (states reset to NotStarted); verify again.
  if ($emailVerified) { $null = Invoke-EmailDomainVerification }
  return ($json | Out-String | ConvertFrom-Json)
}

function New-ZipFromDirectory([string]$sourceDir, [string]$zipPath) {
  # Relative entry names with forward slashes (never Compress-Archive with absolute paths).
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
  $zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $base = (Resolve-Path $sourceDir).Path.TrimEnd('\', '/')
    Get-ChildItem -Path $base -Recurse -File -Force | ForEach-Object {
      $entry = $_.FullName.Substring($base.Length + 1).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entry, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  } finally { $zip.Dispose() }
}

# ---------------------------------------------------------------------------------------------------------------------
Write-Step 'Azure context'
Invoke-Az account set --subscription $SubscriptionId | Out-Null
$script:useSharedMongo = if ($PSBoundParameters.ContainsKey('UseSharedMongo')) {
  if ($SkipInfra) { throw '-UseSharedMongo requires an infrastructure deployment.' }
  [bool]$UseSharedMongo
} elseif (-not $SkipInfra) {
  Get-CurrentMongoMode
} else {
  $true
}
$script:deployerId = (Invoke-Az ad signed-in-user show --query id -o tsv).Trim()
# Alerts go to the signed-in Azure user's mailbox (read at deploy time; never stored in the repo).
$script:alertEmail = (Invoke-Az ad signed-in-user show --query "mail || userPrincipalName" -o tsv).Trim()
if ($script:alertEmail -match '#EXT#') { $script:alertEmail = (Invoke-Az account show --query user.name -o tsv).Trim() }
Write-Host "Subscription $SubscriptionId, resource group $rg, region $Location"

$outputs = $null
$image = Get-CurrentIngestImage

if ($WhatIfOnly) {
  Invoke-InfraDeployment $image | Out-Null
  return
}

# ---- Infrastructure + ingest image ------------------------------------------------------------------------------------
$registryExists = Test-ArmResource "/subscriptions/$SubscriptionId/resourceGroups/$rg/providers/Microsoft.ContainerRegistry/registries/$($names.Registry)" '2025-04-01'

if (-not $SkipInfra -and -not $registryExists) {
  # First run: create everything (jobs on the placeholder image) so the registry exists for az acr build.
  $outputs = Invoke-InfraDeployment $image
}

if (-not $SkipIngestImage) {
  $ErrorActionPreference = 'Continue'
  $tag = (& git -C $repoRoot rev-parse --short HEAD 2>$null)
  $tag = if ($LASTEXITCODE -eq 0 -and $tag) { "$($tag.Trim())-$(Get-Date -Format 'yyyyMMddHHmmss')" } else { Get-Date -Format 'yyyyMMddHHmmss' }
  Write-Step "az acr build $($names.Registry)/${imageRepo}:$tag (ingest/Dockerfile, staged minimal context)"
  # az acr build applies .dockerignore by walking EVERY file in the context (incl. ~80k node_modules files), which
  # stalls for tens of minutes. Stage only what ingest/Dockerfile COPYs (root manifests + shared/ + ingest/).
  $ctx = Join-Path ([IO.Path]::GetTempPath()) "parcelscrub-ingest-ctx-$(Get-Date -Format 'yyyyMMddHHmmss')"
  New-Item -ItemType Directory -Path $ctx -Force | Out-Null
  try {
    foreach ($f in @('package.json', 'package-lock.json', '.dockerignore')) {
      $p = Join-Path $repoRoot $f
      if (Test-Path $p) { Copy-Item $p $ctx }
    }
    foreach ($d in @('shared', 'ingest')) {
      & robocopy (Join-Path $repoRoot $d) (Join-Path $ctx $d) /E /XD node_modules dist /XF '*.tsbuildinfo' .env local.settings.json /NFL /NDL /NJH /NJS /NP | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "staging $d for az acr build failed (robocopy exit $LASTEXITCODE)" }
    }
    & az acr build --subscription $SubscriptionId --registry $names.Registry --image "${imageRepo}:$tag" --file (Join-Path $ctx 'ingest/Dockerfile') $ctx --no-logs
    if ($LASTEXITCODE -ne 0) { throw 'az acr build failed' }
  } finally { Remove-Item $ctx -Recurse -Force -ErrorAction SilentlyContinue }
  $ErrorActionPreference = 'Stop'
  $image = "$($names.Registry).azurecr.io/${imageRepo}:$tag"
}

if (-not $SkipInfra) {
  # Declarative image update: the jobs pick up the new image through the template, never via az containerapp update.
  $outputs = Invoke-InfraDeployment $image
}

if (-not $outputs) {
  $outputs = [pscustomobject]@{
    STATIC_WEB_APP_NAME = @{ value = $names.StaticWebApp }
    FUNCTION_APP_NAME   = @{ value = $names.FunctionApp }
    MIGRATE_JOB_NAME    = @{ value = $names.MigrateJob }
    STATIC_WEB_APP_URL  = @{ value = 'https://' + (Invoke-Az staticwebapp show -n $names.StaticWebApp -g $rg --subscription $SubscriptionId --query defaultHostname -o tsv).Trim() }
  }
}
$swaUrl = $outputs.STATIC_WEB_APP_URL.value

# ---- Build ------------------------------------------------------------------------------------------------------------
if (-not $SkipBuild -and (-not $SkipApi -or -not $SkipWeb)) {
  Write-Step 'npm run build (shared -> web -> api -> ingest)'
  Push-Location $repoRoot
  try {
    $ErrorActionPreference = 'Continue'
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
  } finally { Pop-Location }
}

# ---- api -> Flex Consumption Function App -----------------------------------------------------------------------------
if (-not $SkipApi) {
  Write-Step "Package api/ (dist + production dependencies) -> $($names.FunctionApp)"
  $stage = Join-Path ([IO.Path]::GetTempPath()) "parcelscrub-api-$(Get-Date -Format 'yyyyMMddHHmmss')"
  $zipPath = "$stage.zip"
  New-Item -ItemType Directory -Path $stage -Force | Out-Null
  try {
    Copy-Item (Join-Path $repoRoot 'api/host.json') $stage
    Copy-Item (Join-Path $repoRoot 'api/package.json') $stage
    Copy-Item (Join-Path $repoRoot 'api/dist') (Join-Path $stage 'dist') -Recurse
    Get-ChildItem (Join-Path $stage 'dist') -Recurse -Filter '*.map' | Remove-Item -Force
    if (-not (Test-Path (Join-Path $stage 'dist/api/src/functions/health.js'))) { throw 'api/dist is missing — build failed?' }

    # Production install INSIDE the staged api folder (outside the workspace, so nothing is hoisted).
    Push-Location $stage
    try {
      $ErrorActionPreference = 'Continue'
      # Flex Consumption runs Linux x64: install native optional deps (sharp's libvips) for that platform, not this machine.
      & npm install --omit=dev --no-audit --no-fund --workspaces=false --loglevel=error --os=linux --cpu=x64 --libc=glibc
      if ($LASTEXITCODE -ne 0) { throw 'npm install --omit=dev failed for api' }
    } finally { Pop-Location }

    New-ZipFromDirectory $stage $zipPath
    Write-Step 'az functionapp deployment source config-zip (Flex Consumption, prebuilt package)'
    $ErrorActionPreference = 'Continue'
    & az functionapp deployment source config-zip --subscription $SubscriptionId -g $rg -n $names.FunctionApp --src $zipPath
    if ($LASTEXITCODE -ne 0) { throw 'Function App package deployment failed' }
  } finally {
    Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
  }
}

# ---- web -> Static Web App (static content only) ----------------------------------------------------------------------
if (-not $SkipWeb) {
  Write-Step "swa deploy parcelscrub-prod --env production -> $($names.StaticWebApp)"
  if (-not (Test-Path (Join-Path $repoRoot 'web/dist/index.html'))) { throw 'web/dist/index.html missing — build failed?' }
  $swaCmd = @(if (Get-Command swa -ErrorAction SilentlyContinue) { 'swa' } else { 'npx', '--yes', '@azure/static-web-apps-cli@2' })
  $env:SWA_CLI_DEPLOYMENT_TOKEN = (Invoke-Az staticwebapp secrets list -n $names.StaticWebApp -g $rg --subscription $SubscriptionId --query properties.apiKey -o tsv).Trim()
  Push-Location $repoRoot
  try {
    $exe = $swaCmd[0]
    $swaArgs = @()
    if ($swaCmd.Count -gt 1) { $swaArgs += $swaCmd[1..($swaCmd.Count - 1)] }
    $swaArgs += @('deploy', 'parcelscrub-prod', '--env', 'production')
    $ErrorActionPreference = 'Continue'
    & $exe @swaArgs
    if ($LASTEXITCODE -ne 0) { throw 'swa deploy failed' }
  } finally {
    Remove-Item Env:\SWA_CLI_DEPLOYMENT_TOKEN -ErrorAction SilentlyContinue
    Pop-Location
  }
  Invoke-CloudflarePurgeAfterWebDeploy
}

# ---- Migrations (tier 2: one-shot Container Apps Job, no network change) ------------------------------------------------
if (-not $SkipMigrations) {
  if ($image -eq '') {
    Write-Warning 'Ingest image not built yet (jobs still on the placeholder image) — skipping migrations.'
  } else {
    $jobId = "/subscriptions/$SubscriptionId/resourceGroups/$rg/providers/Microsoft.App/jobs/$($names.MigrateJob)"
    Write-Step "Start $($names.MigrateJob) (ingest cli migrate)"
    $exec = (Invoke-Az rest --method post --url "https://management.azure.com$jobId/start?api-version=$jobsApiVersion" -o json) | Out-String | ConvertFrom-Json
    $execName = $exec.name
    $status = 'Running'
    for ($i = 0; $i -lt 60 -and $status -in @('Running', 'Processing', 'Unknown', ''); $i++) {
      Start-Sleep -Seconds 10
      $ErrorActionPreference = 'Continue'
      $status = (& az rest --method get --url "https://management.azure.com$jobId/executions/${execName}?api-version=$jobsApiVersion" --query properties.status -o tsv 2>$null)
      if ($status) { $status = $status.Trim() } else { $status = 'Unknown' }
      $ErrorActionPreference = 'Stop'
      Write-Host "  $execName : $status"
    }
    if ($status -ne 'Succeeded') { throw "Migration job execution $execName finished with status '$status' (see Log Analytics: ContainerAppConsoleLogs_CL)" }
  }
}

# ---- Health -----------------------------------------------------------------------------------------------------------
Write-Step "Health check $swaUrl/api/health"
$health = $null
for ($i = 1; $i -le 6 -and -not $health; $i++) {
  try {
    $resp = Invoke-WebRequest -Uri "$swaUrl/api/health" -UseBasicParsing -TimeoutSec 60
    $health = $resp.Content | ConvertFrom-Json
  } catch {
    $r = $_.Exception.Response
    if ($r -and [int]$r.StatusCode -eq 503) {
      # PS 7 puts the body in ErrorDetails; Windows PowerShell 5.1 needs the response stream.
      $body = if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { (New-Object IO.StreamReader($r.GetResponseStream())).ReadToEnd() }
      try { $health = $body | ConvertFrom-Json } catch { $health = $null }
    }
    if (-not $health) { Write-Host "  attempt $i failed ($($_.Exception.Message)); retrying in 20 s (Flex cold start)"; Start-Sleep -Seconds 20 }
  }
}
if (-not $health) { throw 'Health endpoint unreachable' }
Write-Host ("  status={0} database={1} storage={2} payments={3} email={4}" -f $health.status, $health.services.database, $health.services.storage, $health.services.payments, $health.services.email)
if (-not ($health.services.database -and $health.services.storage)) { throw 'Essential dependencies (database/storage) are not healthy' }
if (-not $health.services.payments) { Write-Warning 'payments=false: set live Stripe keys in Key Vault (STRIPE-SECRET-KEY / STRIPE-WEBHOOK-SECRET); /api/health returns 503 until then.' }

Write-Step 'Done'
Write-Host "Site:        $swaUrl"
Write-Host "Deployments: $($script:deploymentNames -join ', ')"
