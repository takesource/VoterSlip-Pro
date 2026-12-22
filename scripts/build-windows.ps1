$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$python = if (Test-Path '.\.venv\Scripts\python.exe') { '.\.venv\Scripts\python.exe' } else { 'python' }
& $python scripts\build_engine.py
if ($LASTEXITCODE -ne 0) { throw 'Python engine build failed.' }
npm run build:web
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
npm run build:electron
if ($LASTEXITCODE -ne 0) { throw 'Electron main/preload build failed.' }
npx electron-builder --win nsis --x64 --publish never
if ($LASTEXITCODE -ne 0) { throw 'Windows installer build failed.' }
Write-Host 'Windows installer created in dist-installer.' -ForegroundColor Green
