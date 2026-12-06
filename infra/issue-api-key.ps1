<#
.SYNOPSIS
  Issues a parcelscrub developer API key without it ever leaving this machine except through your clipboard:
  the key is generated locally, copied to the clipboard (never printed), and only its SHA-256 hash is sent to a
  one-off ingest job that registers it in Cosmos DB.
    ./infra/issue-api-key.ps1 -Channel apify -Tier scale
  Paste the clipboard into the consuming system (e.g. the Apify actor's PARCELSCRUB_API_KEY secret), then clear it.
#>
param(
  [ValidateSet('apify', 'direct', 'rapidapi')][string]$Channel = 'apify',
  [ValidateSet('starter', 'growth', 'scale')][string]$Tier = 'scale',
  [string]$Email = ''
)
$ErrorActionPreference = 'Stop'
if (-not $Email) { $Email = (az account show --query user.name -o tsv).Trim() }

$bytes = New-Object byte[] 24
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$key = 'ps_live_' + ([Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_'))
$sha = [Security.Cryptography.SHA256]::Create()
$hash = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($key)) | ForEach-Object { $_.ToString('x2') })
$last4 = $key.Substring($key.Length - 4)

& (Join-Path $PSScriptRoot 'run-ingest.ps1') -Command @('register-api-key', $hash, $last4, $Channel, $Tier, $Email)
if ($LASTEXITCODE) { $key = $null; throw 'Registering the key failed; nothing was copied.' }

Set-Clipboard -Value $key
$key = $null
Write-Host "Key ps_live_...$last4 ($Channel, $Tier) is active and on your clipboard. Paste it where it is needed, then copy something else to clear it."
