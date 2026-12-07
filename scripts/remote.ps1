# Opens Stackee on this computer to your phone or any other computer, behind its password
# (compose.remote.yml). Prints the link to open.
#
#   powershell -ExecutionPolicy Bypass -File scripts\remote.ps1          start, or show the link again
#   powershell -ExecutionPolicy Bypass -File scripts\remote.ps1 -Stop    stop: the links stop working
param([switch]$Stop)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$compose = Join-Path $root "compose.remote.yml"

if ($Stop) {
    docker compose -f $compose down
    Write-Host "Stopped. The remote links no longer work."
    exit 0
}

# The password and the tunnels' status ports must be in .env (their names are checked, never their values).
$envFile = Join-Path $root ".env"
$names = @()
if (Test-Path $envFile) {
    $names = Get-Content $envFile | ForEach-Object { if ($_ -match '^\s*([A-Z_]+)\s*=\s*\S') { $Matches[1] } }
}
$missing = @("GAGESITE_PASSWORD", "TUNNEL_APP_METRICS", "TUNNEL_PREVIEW_METRICS", "TUNNEL_API_METRICS") | Where-Object { $names -notcontains $_ }
if ($missing) {
    Write-Host "Add these to .env first, then restart Stackee's backend:" -ForegroundColor Yellow
    foreach ($name in $missing) {
        if ($name -eq "GAGESITE_PASSWORD") { Write-Host "  GAGESITE_PASSWORD=<a long password>" }
        elseif ($name -eq "TUNNEL_APP_METRICS") { Write-Host "  TUNNEL_APP_METRICS=29021" }
        elseif ($name -eq "TUNNEL_PREVIEW_METRICS") { Write-Host "  TUNNEL_PREVIEW_METRICS=29022" }
        else { Write-Host "  TUNNEL_API_METRICS=29023" }
    }
    exit 1
}

docker compose -f $compose up -d
if ($LASTEXITCODE -ne 0) { Write-Host "Docker couldn't start it. Is Docker Desktop running?" -ForegroundColor Red; exit 1 }

Write-Host "Waiting for the link..."
$link = ""
for ($i = 0; $i -lt 60 -and -not $link; $i++) {
    try {
        $link = (Invoke-RestMethod -Uri "http://127.0.0.1:29021/quicktunnel" -TimeoutSec 2).hostname
    } catch { }
    if (-not $link) { Start-Sleep -Seconds 2 }
}
if (-not $link) {
    Write-Host "No link yet. See why with: docker compose -f compose.remote.yml logs tunnel-app" -ForegroundColor Red
    exit 1
}
Write-Host ""
Write-Host "Open Stackee from anywhere:  https://$link" -ForegroundColor Green
Write-Host "Sign in with GAGESITE_PASSWORD. Keep this computer on and Stackee running."
Write-Host "Stop it with: powershell -ExecutionPolicy Bypass -File scripts\remote.ps1 -Stop"
