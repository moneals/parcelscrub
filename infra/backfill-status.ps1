<#
.SYNOPSIS
  Backfill progress per dataset from the ingest job logs (last -Hours), plus running/failed executions.
  ./infra/backfill-status.ps1
#>
param(
  [int]$Hours = 26,
  [string]$ResourceGroup = 'rg-parcelscrub-prod-fba2',
  [string]$Workspace = 'log-parcelscrub-prod-fba2',
  [string]$Job = 'ingest-backfill-prod-fba2'
)
$ErrorActionPreference = 'Stop'

az containerapp job execution list -n $Job -g $ResourceGroup `
  --query "sort_by([], &properties.startTime)[-6:].{execution:name, status:properties.status, started:properties.startTime}" -o table

$ws = az monitor log-analytics workspace show -g $ResourceGroup -n $Workspace --query customerId -o tsv
# Ignore executions that were stopped (their datasets were re-run elsewhere).
$live = az containerapp job execution list -n $Job -g $ResourceGroup --query "[?properties.status!='Stopped'].name" -o tsv
$names = ($live | ForEach-Object { "'$_'" }) -join ','
$q = @"
ContainerAppConsoleLogs_CL
| where TimeGenerated > ago($($Hours)h) and ContainerJobName_s == '$Job'
| where ContainerGroupName_s has_any ($names)
| extend j = parse_json(Log_s)
| where isnotempty(tostring(j.dataset))
| summarize rowsSoFar = max(toint(j.rows)), rowsTotal = max(toint(j.rowsRead)), written = max(toint(j.opsWritten)),
            complete = countif(tostring(j.msg) == 'backfill complete'), errors = countif(toint(j.level) >= 50),
            lastSeen = max(TimeGenerated) by dataset = tostring(j.dataset)
| extend state = iff(complete > 0, 'done', iff(errors > 0 and lastSeen < ago(10m), 'FAILED', 'running'))
| project dataset, state, rowsSoFar, rowsTotal, written, lastSeen
| order by lastSeen desc
"@ -replace '\r?\n', ' '  # az.cmd truncates multi-line arguments at the first newline
(az monitor log-analytics query -w $ws --analytics-query $q -o json | Out-String | ConvertFrom-Json) |
  Format-Table dataset, state, rowsSoFar, rowsTotal, written, lastSeen -AutoSize
Write-Host 'Re-run a failed dataset with: ./infra/start-backfill.ps1 -Datasets <id>[,<id>...]'
