<#
Restarts Stackee's backend without cutting off work: it waits until no bot is mid-task, no lead is
deciding, the Chief isn't answering and nothing runs on your server (GET /api/busy), then stops the
backend on the port and starts it again in this window.

  scripts\restart-backend.ps1            # wait until idle, then restart
  scripts\restart-backend.ps1 -Now       # restart right away (work in progress stops part-way)
  scripts\restart-backend.ps1 -MaxWaitMinutes 30
#>
param(
    [switch]$Now,
    [int]$Port = 8001,
    [int]$MaxWaitMinutes = 60
)

$root = Split-Path -Parent $PSScriptRoot
$deadline = (Get-Date).AddMinutes($MaxWaitMinutes)
$last = ""

if (-not $Now) {
    while ($true) {
        try {
            $state = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/busy" -TimeoutSec 10
        } catch {
            if ($_.Exception.Response) {
                Write-Host "This backend can't say what's running (it's older than this script). Not restarting. Use -Now to restart anyway."
                exit 1
            }
            Write-Host "The backend isn't answering, so nothing is running: restarting."
            break
        }
        if ($state.idle) { break }
        $now = ($state.busy -join "; ")
        if ($now -ne $last) {
            Write-Host ("Waiting for: " + $now)
            $last = $now
        }
        if ((Get-Date) -gt $deadline) {
            Write-Host "Still busy after $MaxWaitMinutes minutes. Not restarting. Run again, or use -Now."
            exit 1
        }
        Start-Sleep -Seconds 10
    }
}

foreach ($conn in Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    $parent = (Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)").ParentProcessId
    Stop-Process -Id $conn.OwningProcess -Force -Confirm:$false -ErrorAction SilentlyContinue
    if ($parent) { Stop-Process -Id $parent -Force -Confirm:$false -ErrorAction SilentlyContinue }
}
for ($i = 0; $i -lt 50 -and (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue); $i++) {
    Start-Sleep -Milliseconds 200
}
# A restarter (backend/app/serve.py) may be looking after it: it starts the backend again by itself.
# Give it a moment; only one backend runs on the data folder (app/single.py), so don't start a second.
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 500
    if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
        Write-Host "The backend's restarter (serve.py) started it again on port $Port. Done."
        exit 0
    }
}
Write-Host "Starting the backend on port $Port..."
Set-Location $root
uv run --project backend uvicorn app.main:app --app-dir backend --port $Port --no-proxy-headers
