# Sets up Gamemaster on a Windows computer: Node.js, packages, the build, and a Desktop shortcut.
# Run it by double-clicking Setup.cmd, or:  powershell -ExecutionPolicy Bypass -File setup.ps1 [-Yes] [-NoShortcut]
#   -Yes         no questions (installs Node.js with winget if it's missing)
#   -NoShortcut  don't put a Gamemaster shortcut on the Desktop / in the Start menu
param([switch]$Yes, [switch]$NoShortcut)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Step($n, $text) { Write-Host ""; Write-Host "[$n/4] $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host ""; Write-Host "Setup stopped: $text" -ForegroundColor Red; exit 1 }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

Write-Host "Gamemaster setup" -ForegroundColor White
Write-Host "Folder: $PSScriptRoot"

# 1. Node.js 18 or newer
Step 1 'Checking for Node.js (18 or newer)'
$node = Get-Command node -ErrorAction SilentlyContinue
$major = 0
if ($node) { $major = [int]((& node --version).TrimStart('v').Split('.')[0]) }
if ($major -lt 18) {
  if ($node) { Write-Host "Node.js $(& node --version) is too old." } else { Write-Host 'Node.js is not installed.' }
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Fail 'Install Node.js (the LTS version) from https://nodejs.org, then run Setup.cmd again.'
  }
  $go = $Yes
  if (-not $go) { $go = (Read-Host 'Install Node.js LTS now with winget? (Y/n)') -notmatch '^[nN]' }
  if (-not $go) { Fail 'Node.js is needed. Install it from https://nodejs.org, then run Setup.cmd again.' }
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  Refresh-Path
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Fail 'Node.js was installed but this window cannot see it yet. Close this window and double-click Setup.cmd again.'
  }
}
Write-Host "Node.js $(& node --version) found."

# 2. Packages (exact versions from package-lock.json)
Step 2 'Installing packages (npm ci), about a minute'
& npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Fail 'npm ci failed (see the messages above). Check the internet connection and run Setup.cmd again.' }

# 3. Build dist/gamemaster.html and the Stockfish engine files
Step 3 'Building the app'
& npm run build
if ($LASTEXITCODE -ne 0) { Fail 'the build failed (see the messages above).' }

# 4. Shortcuts
Step 4 'Shortcuts'
if ($NoShortcut) {
  Write-Host 'Skipped (-NoShortcut). Start Gamemaster by double-clicking Start-Gamemaster.cmd in this folder.'
} else {
  $target = Join-Path $PSScriptRoot 'Start-Gamemaster.cmd'
  $shell = New-Object -ComObject WScript.Shell
  $places = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))
  foreach ($dir in $places) {
    $lnk = $shell.CreateShortcut((Join-Path $dir 'Gamemaster.lnk'))
    $lnk.TargetPath = $target
    $lnk.WorkingDirectory = $PSScriptRoot
    $lnk.Description = 'Start Gamemaster'
    $lnk.Save()
  }
  Write-Host 'Added a Gamemaster shortcut to the Desktop and the Start menu.'
}

Write-Host ""
Write-Host 'Gamemaster is set up.' -ForegroundColor Green
Write-Host 'To play: double-click the Gamemaster shortcut (or Start-Gamemaster.cmd in this folder).'
Write-Host 'It opens in your browser at http://127.0.0.1:8770/ . Keep the small black window open while you play.'
