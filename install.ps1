$ErrorActionPreference = 'Stop'

$repo = 'mre31/pablo'
$installDir = if ($env:PABLO_INSTALL_DIR) { $env:PABLO_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Pablo\bin' }
$binary = Join-Path $installDir 'pablo.exe'
$url = "https://github.com/$repo/releases/latest/download/pablo-windows-x64.exe"

New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Write-Host 'Downloading Pablo...'
$ProgressPreference = 'SilentlyContinue'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("pablo-" + [guid]::NewGuid().ToString('N') + '.exe')
try {
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $tmp

  $sums = $null
  try {
    $sums = (Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/$repo/releases/latest/download/SHA256SUMS").Content
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
  } catch {
    Write-Warning 'No SHA256SUMS published for this release; skipping checksum verification.'
  }
  if ($sums) {
    $assetName = 'pablo-windows-x64.exe'
    $line = @($sums -split "`n" | Where-Object { $_ -match ('\s\*?' + [regex]::Escape($assetName) + '\s*$') })[0]
    $expected = if ($line) { ($line.Trim() -split '\s+')[0] } else { $null }
    $actual = (Get-FileHash -Algorithm SHA256 -Path $tmp).Hash
    if (-not $expected -or $expected -ne $actual) { throw "Checksum verification FAILED for $assetName; aborting." }
    Write-Host 'Checksum verified.'
  }

  Move-Item -Force -Path $tmp -Destination $binary
} finally {
  if (Test-Path $tmp) { Remove-Item -Force $tmp }
}

$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$pathEntries = @($userPath -split ';' | Where-Object { $_ })
if ($pathEntries -notcontains $installDir) {
  [Environment]::SetEnvironmentVariable('Path', (($pathEntries + $installDir) -join ';'), 'User')
  $env:Path = "$installDir;$env:Path"
}

Write-Host "Pablo installed to $binary"
Write-Host "Run 'pablo doctor' to verify the agy dependency. Restart your terminal if needed."
