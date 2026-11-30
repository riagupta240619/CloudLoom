$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (Test-Path '.env') {
  Write-Host '.env already exists. Existing credentials and configuration were not changed.'
  exit 0
}
function New-Secret {
  [byte[]]$bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return [System.BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}
$config = Get-Content '.env.example' -Raw
$config = $config.Replace('BRIDGE_TOKEN=', ('BRIDGE_TOKEN=' + (New-Secret)))
$config = $config.Replace('JWT_SECRET_KEY=', ('JWT_SECRET_KEY=' + (New-Secret)))
$config = $config.Replace('SYNTHOSEC_API_KEY=', ('SYNTHOSEC_API_KEY=' + (New-Secret)))
[System.IO.File]::WriteAllText((Join-Path $root '.env'), $config, (New-Object System.Text.UTF8Encoding($false)))
Write-Host 'Created .env with random secure internal tokens. Real AWS remains disabled.'
