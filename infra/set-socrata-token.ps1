<#
.SYNOPSIS
  Stores the NYC Open Data (Socrata) app token in the prod Key Vault and wires it into the ingest jobs.
  The token is read with a hidden prompt, verified against Socrata, and never echoed, logged, or written to disk.
#>
param(
  [string]$VaultName = 'kv-parcelscrub-prod-fba2',
  [string]$Domain = 'data.cityofnewyork.us'
)
$ErrorActionPreference = 'Stop'

while ($true) {
  $token = [Net.NetworkCredential]::new('', (Read-Host 'Socrata app token' -AsSecureString)).Password.Trim()
  if ($token -notmatch '^[A-Za-z0-9]{10,}$') { Write-Warning 'That does not look like an app token (letters and digits only). Try again.'; continue }
  try {
    # In-process request: the token never appears on a command line.
    $null = Invoke-RestMethod "https://$Domain/resource/eabe-havv.json?`$limit=1" -Headers @{ 'X-App-Token' = $token } -TimeoutSec 60
    break
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    if ($code -eq 403) { Write-Warning 'Socrata rejected that token (403). Check it and try again.'; continue }
    throw "Could not verify the token with Socrata (HTTP $code): $($_.Exception.Message)"
  }
}
Write-Host 'Token verified with Socrata.'

$tmp = New-TemporaryFile
try {
  Set-Content -Path $tmp -Value $token -NoNewline
  az keyvault secret set --vault-name $VaultName --name SOCRATA-APP-TOKEN --file $tmp -o none
  if ($LASTEXITCODE) { throw 'Failed to set SOCRATA-APP-TOKEN' }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  $token = $null
}
Write-Host 'Stored in Key Vault. Updating the ingest jobs (infrastructure only; no new image, api or web deploy)...'

& (Join-Path $PSScriptRoot 'deploy.ps1') -SkipIngestImage -SkipBuild -SkipApi -SkipWeb -SkipMigrations
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Write-Host 'Done. New ingest job runs send X-App-Token; executions already running keep their old settings.'
