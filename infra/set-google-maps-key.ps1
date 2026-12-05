<#
.SYNOPSIS
  Stores a Google Maps Embed API key in the prod Key Vault and wires it into the Function App, which turns the
  building page's "Street view" button into an embedded panorama (instead of a Google Maps link).
  Create the key in Google Cloud: APIs & Services > Credentials > Create API key, then restrict it to
  "Maps Embed API" and HTTP referrers https://www.parcelscrub.com/* (the Maps Embed API is free).
#>
param([string]$VaultName = 'kv-parcelscrub-prod-fba2')
$ErrorActionPreference = 'Stop'

while ($true) {
  $key = [Net.NetworkCredential]::new('', (Read-Host 'Google Maps Embed API key' -AsSecureString)).Password.Trim()
  if ($key -match '^AIza[0-9A-Za-z_-]{35}$') { break }
  Write-Warning 'That does not look like a Google API key (AIza... 39 characters). Try again.'
}

$tmp = New-TemporaryFile
try {
  Set-Content -Path $tmp -Value $key -NoNewline
  az keyvault secret set --vault-name $VaultName --name GOOGLE-MAPS-EMBED-KEY --file $tmp -o none
  if ($LASTEXITCODE) { throw 'Failed to set GOOGLE-MAPS-EMBED-KEY' }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  $key = $null
}
Write-Host 'Stored in Key Vault. Updating the Function App settings (infrastructure only)...'

& (Join-Path $PSScriptRoot 'deploy.ps1') -SkipIngestImage -SkipBuild -SkipApi -SkipWeb -SkipMigrations
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Write-Host 'Done. Building pages pick up the embedded Street View within a few minutes (Key Vault reference refresh).'
