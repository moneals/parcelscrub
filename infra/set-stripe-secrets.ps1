<#
.SYNOPSIS
  Stores the live Stripe secrets in the prod Key Vault, restarts the Function App, and checks /api/health.
  Secrets are read with hidden prompts and never echoed, logged, or written to disk.
#>
param(
  [string]$ResourceGroup = 'rg-parcelscrub-prod-fba2',
  [string]$VaultName = 'kv-parcelscrub-prod-fba2',
  [string]$FunctionApp = 'func-parcelscrub-prod-fba2',
  [string]$SiteUrl = 'https://purple-coast-0f81a320f.5.azurestaticapps.net'
)
$ErrorActionPreference = 'Stop'

function Read-Secret([string]$Prompt, [string]$Pattern) {
  while ($true) {
    $plain = [Net.NetworkCredential]::new('', (Read-Host $Prompt -AsSecureString)).Password
    if ($plain -match $Pattern) { return $plain }
    Write-Warning "That doesn't look right (expected $Pattern). Try again."
  }
}

$secretKey = Read-Secret 'Stripe LIVE secret key (sk_live_... or rk_live_...)' '^(sk|rk)_live_[A-Za-z0-9]{16,}$'
$webhookSecret = Read-Secret 'Webhook signing secret for parcelscrub-prod (whsec_...)' '^whsec_[A-Za-z0-9]{16,}$'

# Pass values via files so they don't appear on the az command line / process list.
$tmp = New-TemporaryFile
try {
  Set-Content -Path $tmp -Value $secretKey -NoNewline
  az keyvault secret set --vault-name $VaultName --name STRIPE-SECRET-KEY --file $tmp -o none
  if ($LASTEXITCODE) { throw 'Failed to set STRIPE-SECRET-KEY' }
  Set-Content -Path $tmp -Value $webhookSecret -NoNewline
  az keyvault secret set --vault-name $VaultName --name STRIPE-WEBHOOK-SECRET --file $tmp -o none
  if ($LASTEXITCODE) { throw 'Failed to set STRIPE-WEBHOOK-SECRET' }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  $secretKey = $null; $webhookSecret = $null
}
Write-Host 'Secrets stored in Key Vault.'

# Key Vault reference values are cached by App Service; a restart alone does not re-fetch them.
$appId = az functionapp show -g $ResourceGroup -n $FunctionApp --query id -o tsv
az rest --method post --url "$appId/config/configreferences/appsettings/refresh?api-version=2022-03-01" -o none
if ($LASTEXITCODE) { Write-Warning 'Key Vault reference refresh failed; values may take up to 24h to update.' }
az functionapp restart -g $ResourceGroup -n $FunctionApp -o none
Write-Host 'Function App restarted; waiting for health...'
for ($i = 0; $i -lt 12; $i++) {
  Start-Sleep 10
  $body = curl.exe -s "$SiteUrl/api/health"
  if ($body -match '"payments":true') { Write-Host "Healthy: $body"; exit 0 }
}
Write-Warning "payments still false: $body (Key Vault references can take a few minutes; re-check $SiteUrl/api/health)"
exit 1
