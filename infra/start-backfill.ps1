<#
.SYNOPSIS
  Starts an ingest-backfill execution for one or more datasets, e.g.
    ./infra/start-backfill.ps1 -Datasets reference
    ./infra/start-backfill.ps1 -Datasets 3h2n-5cm9,6bgk-3dad
  The execution reuses the job's current container spec (image, env, resources) and only overrides the args.
  (`az containerapp job start --args` rebuilds the container from CLI flags and drops env vars/resources.)
  -BatchSize / -WritePauseMs throttle a heavy backfill (e.g. 311) so it leaves headroom on the shared Mongo cluster:
    ./infra/start-backfill.ps1 -Datasets erm2-nwe9 -BatchSize 200 -WritePauseMs 500
#>
param(
  [Parameter(Mandatory)][string[]]$Datasets,
  [int]$BatchSize,
  [int]$WritePauseMs,
  [string]$ResourceGroup = 'rg-parcelscrub-prod-fba2',
  [string]$Job = 'ingest-backfill-prod-fba2'
)
$ErrorActionPreference = 'Stop'

$j = az containerapp job show -n $Job -g $ResourceGroup -o json | ConvertFrom-Json
if ($LASTEXITCODE) { throw "Job $Job not found" }
$c = $j.properties.template.containers[0]
$overrides = @{}
if ($BatchSize) { $overrides['INGEST_BATCH_SIZE'] = "$BatchSize" }
if ($WritePauseMs) { $overrides['INGEST_WRITE_PAUSE_MS'] = "$WritePauseMs" }
$envVars = @($c.env | Where-Object { -not $overrides.ContainsKey($_.name) }) + @($overrides.GetEnumerator() | ForEach-Object { @{ name = $_.Key; value = $_.Value } })
$container = [ordered]@{
  name = $c.name
  image = $c.image
  args = @('backfill', ($Datasets -join ','))
  resources = $c.resources
  env = $envVars
}
$body = New-TemporaryFile
try {
  @{ containers = @($container) } | ConvertTo-Json -Depth 10 -Compress | Set-Content $body -Encoding utf8
  $r = az rest --method post --url "$($j.id)/start?api-version=2024-03-01" --body "@$body" -o json | ConvertFrom-Json
  if ($LASTEXITCODE) { throw 'Failed to start the execution' }
} finally {
  Remove-Item $body -Force -ErrorAction SilentlyContinue
}
Write-Host "Started $($r.name): backfill $($Datasets -join ',')"
