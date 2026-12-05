<#
.SYNOPSIS
  Stores the Cloudflare API token (Zone → Cache Purge, parcelscrub.com only) in the prod Key Vault and wires it into
  the ingest jobs so changed building pages are purged from the edge cache.
  The token is read with a hidden prompt, verified against Cloudflare, and never echoed, logged, or written to disk.
#>
param(
  [string]$VaultName = 'kv-parcelscrub-prod-fba2'
)
$ErrorActionPreference = 'Stop'

while ($true) {
  $token = [Net.NetworkCredential]::new('', (Read-Host 'Cloudflare API token' -AsSecureString)).Password.Trim()
  if ($token -notmatch '^[A-Za-z0-9_-]{30,}$') { Write-Warning 'That does not look like a Cloudflare API token. Try again.'; continue }
  try {
    # In-process request: the token never appears on a command line.
    $r = Invoke-RestMethod 'https://api.cloudflare.com/client/v4/user/tokens/verify' -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 30
    if ($r.success -and $r.result.status -eq 'active') { break }
    Write-Warning "Cloudflare reports the token as '$($r.result.status)'. Try again."
  } catch {
    Write-Warning "Cloudflare rejected that token ($($_.Exception.Response.StatusCode.value__)). Try again."
  }
}
Write-Host 'Token verified with Cloudflare.'

$tmp = New-TemporaryFile
try {
  Set-Content -Path $tmp -Value $token -NoNewline
  az keyvault secret set --vault-name $VaultName --name CLOUDFLARE-API-TOKEN --file $tmp -o none
  if ($LASTEXITCODE) { throw 'Failed to set CLOUDFLARE-API-TOKEN' }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  $token = $null
}
Write-Host 'Stored in Key Vault. Updating the ingest jobs (infrastructure only)...'

& (Join-Path $PSScriptRoot 'deploy.ps1') -SkipIngestImage -SkipBuild -SkipApi -SkipWeb -SkipMigrations
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Write-Host 'Done. Ingest runs started from now on purge changed pages from Cloudflare.'
