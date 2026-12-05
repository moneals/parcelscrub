<#
.SYNOPSIS
  Stores the RapidAPI proxy secret (RapidAPI Studio > your API > Settings/Security > "X-RapidAPI-Proxy-Secret")
  in the prod Key Vault and wires it into the Function App. Requests carrying this header are trusted as RapidAPI
  gateway traffic (RapidAPI enforces the plan quota; we meter per X-RapidAPI-User).
  The secret is read with a hidden prompt and never echoed, logged, or written anywhere but Key Vault.
#>
param([string]$VaultName = 'kv-parcelscrub-prod-fba2')
$ErrorActionPreference = 'Stop'

while ($true) {
  $secret = [Net.NetworkCredential]::new('', (Read-Host 'RapidAPI proxy secret' -AsSecureString)).Password.Trim()
  if ($secret -match '^[A-Za-z0-9-]{20,}$') { break }
  Write-Warning 'That does not look like a RapidAPI proxy secret (letters, digits, dashes; 20+ chars). Try again.'
}

$tmp = New-TemporaryFile
try {
  Set-Content -Path $tmp -Value $secret -NoNewline
  az keyvault secret set --vault-name $VaultName --name RAPIDAPI-PROXY-SECRET --file $tmp -o none
  if ($LASTEXITCODE) { throw 'Failed to set RAPIDAPI-PROXY-SECRET' }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  $secret = $null
}
Write-Host 'Stored in Key Vault. Updating the Function App settings (infrastructure only)...'

& (Join-Path $PSScriptRoot 'deploy.ps1') -SkipIngestImage -SkipBuild -SkipApi -SkipWeb -SkipMigrations
if ($LASTEXITCODE) { exit $LASTEXITCODE }
az functionapp restart -g rg-parcelscrub-prod-fba2 -n func-parcelscrub-prod-fba2 -o none
Write-Host 'Done. RapidAPI test calls should succeed within a few minutes (Key Vault reference refresh).'
