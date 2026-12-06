<#
.SYNOPSIS
  Runs one ingest CLI command as a one-off execution of a manual Container Apps Job and waits for it, e.g.
    ./infra/run-ingest.ps1 codes
    ./infra/run-ingest.ps1 ll97-list
  The execution reuses the job's container spec (image, env, Key Vault secrets, resources) and only overrides args.
  Defaults to the short-timeout migrate job; use -Job ingest-backfill-prod-fba2 for long-running commands.
#>
[CmdletBinding(PositionalBinding = $false)]
param(
  [Parameter(Mandatory, Position = 0, ValueFromRemainingArguments)][string[]]$Command,
  [string]$ResourceGroup = 'rg-parcelscrub-prod-fba2',
  [string]$Job = 'ingest-migrate-prod-fba2',
  [switch]$NoWait
)
$ErrorActionPreference = 'Stop'

$j = az containerapp job show -n $Job -g $ResourceGroup -o json | ConvertFrom-Json
if ($LASTEXITCODE) { throw "Job $Job not found" }
$c = $j.properties.template.containers[0]
$container = [ordered]@{ name = $c.name; image = $c.image; args = @($Command); resources = $c.resources; env = $c.env }
$body = New-TemporaryFile
try {
  [IO.File]::WriteAllText($body, (@{ containers = @($container) } | ConvertTo-Json -Depth 10 -Compress))
  $r = az rest --method post --url "$($j.id)/start?api-version=2024-03-01" --body "@$body" -o json | ConvertFrom-Json
  if ($LASTEXITCODE) { throw 'Failed to start the execution' }
} finally {
  Remove-Item $body -Force -ErrorAction SilentlyContinue
}
Write-Host "Started $($r.name): $($Command[0])"
if ($NoWait) { return }

for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep 10
  $status = az containerapp job execution show -n $Job -g $ResourceGroup --job-execution-name $r.name --query properties.status -o tsv
  if ($status -in 'Succeeded', 'Failed', 'Stopped', 'Degraded') { break }
}
Write-Host "Execution $($r.name): $status"
if ($status -ne 'Succeeded') { exit 1 }
