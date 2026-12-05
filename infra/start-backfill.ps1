<#
.SYNOPSIS
  Starts an ingest-backfill execution for one or more datasets, e.g.
    ./infra/start-backfill.ps1 -Datasets reference
    ./infra/start-backfill.ps1 -Datasets 3h2n-5cm9,6bgk-3dad
  The execution reuses the job's current container spec (image, env, resources) and only overrides the args.
  (`az containerapp job start --args` rebuilds the container from CLI flags and drops env vars/resources.)
#>
param(
  [Parameter(Mandatory)][string[]]$Datasets,
  [string]$ResourceGroup = 'rg-parcelscrub-prod-fba2',
  [string]$Job = 'ingest-backfill-prod-fba2'
)
$ErrorActionPreference = 'Stop'

$j = az containerapp job show -n $Job -g $ResourceGroup -o json | ConvertFrom-Json
if ($LASTEXITCODE) { throw "Job $Job not found" }
$c = $j.properties.template.containers[0]
$container = [ordered]@{
  name = $c.name
  image = $c.image
  args = @('backfill', ($Datasets -join ','))
  resources = $c.resources
  env = $c.env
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
