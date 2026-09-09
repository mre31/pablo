$ErrorActionPreference = 'Stop'

$repo = 'mre31/pablo'
$installDir = if ($env:PABLO_INSTALL_DIR) { $env:PABLO_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Pablo\bin' }
$binary = Join-Path $installDir 'pablo.exe'
$url = "https://github.com/$repo/releases/latest/download/pablo-windows-x64.exe"

New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Write-Host 'Downloading Pablo...'
Invoke-WebRequest -Uri $url -OutFile $binary

$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$pathEntries = @($userPath -split ';' | Where-Object { $_ })
if ($pathEntries -notcontains $installDir) {
  [Environment]::SetEnvironmentVariable('Path', (($pathEntries + $installDir) -join ';'), 'User')
  $env:Path = "$installDir;$env:Path"
}

Write-Host "Pablo installed to $binary"
Write-Host "Run 'pablo doctor' to verify the agy dependency. Restart your terminal if needed."
