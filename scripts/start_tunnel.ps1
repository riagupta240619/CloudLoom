param(
    [ValidateSet("Start", "CopyEdgeToken", "CopyInviteCode", "Status", "Stop")]
    [string]$Action = "Start"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$envFile = Join-Path $root ".env.tunnel"
$origin = "https://cloudloom-git-deploy-vercel-cloud-vm-pilot-ria-guptas-projects.vercel.app"

function New-RandomHex {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([System.BitConverter]::ToString($bytes)).Replace("-", "").ToLowerInvariant()
}

if (!(Test-Path -LiteralPath $envFile)) {
    if ($Action -ne "Start") { throw "Run -Action Start first." }
    $lines = @(
        "BRIDGE_TOKEN=$(New-RandomHex)",
        "JWT_SECRET_KEY=$(New-RandomHex)",
        "SYNTHOSEC_API_KEY=$(New-RandomHex)",
        "CLOUDLOOM_EDGE_TOKEN=$(New-RandomHex)",
        "CLOUDLOOM_INVITE_CODE=$(New-RandomHex)",
        "CLOUDLOOM_PUBLIC_ORIGIN=$origin",
        "ENABLE_REAL_AWS=false",
        "ALLOW_S3_PUBLISH=false",
        "CLOUDLOOM_REQUIRE_VERIFIED_EMAIL=false"
    )
    $stream = [System.IO.File]::Open($envFile, [System.IO.FileMode]::CreateNew)
    $writer = [System.IO.StreamWriter]::new($stream, [System.Text.UTF8Encoding]::new($false))
    try { foreach ($line in $lines) { $writer.WriteLine($line) } }
    finally { $writer.Dispose() }
    Write-Host "Created ignored local .env.tunnel. Secrets were not printed."
}

$settings = @{}
foreach ($line in Get-Content -LiteralPath $envFile) {
    if ($line -match "^([A-Z0-9_]+)=(.*)$") {
        if ($settings.ContainsKey($Matches[1])) { throw "Duplicate setting in .env.tunnel." }
        $settings[$Matches[1]] = $Matches[2]
    }
}
foreach ($key in @("BRIDGE_TOKEN","JWT_SECRET_KEY","SYNTHOSEC_API_KEY","CLOUDLOOM_EDGE_TOKEN","CLOUDLOOM_INVITE_CODE")) {
    if (!$settings.ContainsKey($key) -or $settings[$key] -cnotmatch "^[a-f0-9]{64}$") {
        throw "Missing or invalid $key in .env.tunnel."
    }
}
if ($settings.CLOUDLOOM_PUBLIC_ORIGIN -ne $origin) { throw "The tunnel origin does not match the approved Vercel branch URL." }
if ($Action -eq "CopyEdgeToken") {
    Set-Clipboard -Value $settings.CLOUDLOOM_EDGE_TOKEN
    Write-Host "Edge token copied. Paste only into the CloudLoom Vercel environment-variable form. Clear clipboard after saving."
    exit 0
}
if ($Action -eq "CopyInviteCode") {
    Set-Clipboard -Value $settings.CLOUDLOOM_INVITE_CODE
    Write-Host "Invite copied. Use only in CloudLoom's private registration form. Clear clipboard after use."
    exit 0
}

# Compose gives process environment precedence over the env file. Override
# these known settings for this script process so stale local settings cannot
# change the intended origin or tokens.
foreach ($key in @("BRIDGE_TOKEN","JWT_SECRET_KEY","SYNTHOSEC_API_KEY","CLOUDLOOM_EDGE_TOKEN","CLOUDLOOM_INVITE_CODE","CLOUDLOOM_PUBLIC_ORIGIN")) {
    [Environment]::SetEnvironmentVariable($key, $settings[$key], "Process")
}
[Environment]::SetEnvironmentVariable("CLOUDLOOM_REQUIRE_VERIFIED_EMAIL", "false", "Process")
foreach ($key in @("CLOUDLOOM_SMTP_HOST","CLOUDLOOM_SMTP_FROM","CLOUDLOOM_SMTP_USER","CLOUDLOOM_SMTP_PASSWORD")) {
    [Environment]::SetEnvironmentVariable($key, "", "Process")
}

if (!(Get-Command docker -ErrorAction SilentlyContinue)) { throw "Docker Desktop is required." }
$composeArgs = @("compose", "--project-name", "cloudloom-tunnel", "--env-file", $envFile, "-f", "compose.yaml", "-f", "compose.personal.yaml", "-f", "compose.tunnel.yaml")
if ($Action -eq "Stop") {
    & docker @composeArgs down
    if ($LASTEXITCODE -ne 0) { throw "Failed to stop the tunnel project." }
    Write-Host "Tunnel stopped; its separate data volumes were preserved."
    exit 0
}
if ($Action -eq "Status") {
    & docker @composeArgs ps
    & docker @composeArgs logs --tail 40 cloudflared
    exit $LASTEXITCODE
}
if (!(Test-Path "vendors/synthosec/backend/Dockerfile") -or !(Test-Path "vendors/cloudguardian/backend/requirements.txt")) {
    throw "Submodules are missing. Run git submodule update --init --recursive."
}
& docker @composeArgs config --quiet
if ($LASTEXITCODE -ne 0) { throw "Compose validation failed; no tunnel started." }
# Verify the effective configuration never publishes any Docker service ports.
$effective = (& docker @composeArgs config --format json | Out-String) | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw "Unable to verify merged Compose configuration." }
foreach ($service in $effective.services.PSObject.Properties) {
    if ($service.Value.ports -and $service.Value.ports.Count -gt 0) {
        throw "Unexpected published port on $($service.Name); refusing to start tunnel."
    }
}
if ($effective.services.cloudloom.environment.CLOUDLOOM_HOSTED_PILOT -ne "true" -or
    $effective.services.cloudloom.environment.CLOUDLOOM_MULTIUSER -ne "true" -or
    $effective.services.cloudloom.environment.CLOUDLOOM_SYNTHETIC_ONLY -ne "true") {
    throw "Gateway security verification failed."
}
Write-Host "Starting the separate cloudloom-tunnel Docker project. First build may take several minutes."
& docker @composeArgs up --build -d
if ($LASTEXITCODE -ne 0) { throw "Docker startup failed. Inspect the compose logs." }
$url = $null
for ($attempt = 0; $attempt -lt 24; $attempt++) {
    $logs = (& docker @composeArgs logs --tail 100 cloudflared 2>&1 | Out-String)
    $urls = [regex]::Matches($logs, "https://[a-z0-9-]+\.trycloudflare\.com")
    if ($urls.Count -gt 0) { $url = $urls[$urls.Count - 1].Value; break }
    Start-Sleep -Seconds 5
}
if (!$url) {
    & docker @composeArgs stop cloudflared
    throw "No tunnel URL obtained. The connector was stopped. Check -Action Status and retry."
}
# Wait for the public health endpoint and confirm direct API access is blocked.
if (!(Get-Command curl.exe -ErrorAction SilentlyContinue)) {
    & docker @composeArgs stop cloudflared
    throw "curl.exe is required for the public gateway checks; the tunnel was stopped."
}
$healthy = $false
for ($attempt = 0; $attempt -lt 12; $attempt++) {
    $health = (& curl.exe -fsS --max-time 7 "$url/health" 2>$null | Out-String)
    if ($LASTEXITCODE -eq 0 -and $health -match '"status"\s*:\s*"ok"') { $healthy = $true; break }
    Start-Sleep -Seconds 5
}
$denied = (& curl.exe -sS --max-time 10 -w "\n%{http_code}" "$url/api/account/mode" 2>$null | Out-String)
if (!$healthy -or $denied -notmatch "Gateway authentication required" -or $denied -notmatch "403\s*$") {
    & docker @composeArgs stop cloudflared
    throw "Public health or unauthenticated-access check failed. The connector was stopped."
}
Write-Host ""
Write-Host "Temporary CloudLoom backend URL: $url" -ForegroundColor Green
Write-Host "Send only this URL to ChatGPT. Never send the edge token, invitation or .env.tunnel."
Write-Host "Vercel frontend: $origin"
Write-Host "Next: use -Action CopyEdgeToken and paste into Vercel Preview environment variable CLOUDLOOM_EDGE_TOKEN."
Write-Host "Keep Docker Desktop running. Stop with -Action Stop (no volumes deleted)."
