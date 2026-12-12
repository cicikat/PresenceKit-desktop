param([string]$Python = "python", [switch]$UseInstalled)
$ErrorActionPreference = "Stop"
$Sidecar = Join-Path (Split-Path -Parent $PSScriptRoot) 'browser-sidecar'
$Interpreter = $Python
& node (Join-Path $PSScriptRoot 'build-space-preview-runtime.mjs')
if ($LASTEXITCODE) { throw 'Build of the desktop lockfile Three.js runtime failed' }
if (!$UseInstalled) {
    $Venv = Join-Path $Sidecar '.build/space-preview-venv'
    & $Python -m venv $Venv
    if ($LASTEXITCODE) { throw 'Preview venv creation failed' }
    $Interpreter = Join-Path $Venv 'Scripts/python.exe'
    & $Interpreter -m pip install 'playwright==1.58.0' 'pyinstaller==6.19.0'
    if ($LASTEXITCODE) { throw 'Preview packaging dependencies failed' }
    $env:PLAYWRIGHT_BROWSERS_PATH = '0'
    & $Interpreter -m playwright install chromium
    if ($LASTEXITCODE) { throw 'Preview browser installation failed' }
}
$Pack = @('--noconfirm','--onedir','--console','--name','space-preview','--collect-all','playwright',
    '--add-data',"$(Join-Path $Sidecar '.preview-runtime/space');space-preview-runtime",
    '--distpath',(Join-Path $Sidecar '.build/space-preview/dist'),'--workpath',(Join-Path $Sidecar '.build/space-preview'),
    '--specpath',(Join-Path $Sidecar '.build/space-preview'),(Join-Path $Sidecar 'space_preview.py'))
& $Interpreter -m PyInstaller @Pack
if ($LASTEXITCODE) { throw 'Preview packaging failed' }
$Built = Join-Path $Sidecar '.build/space-preview/dist/space-preview'
$Target = Join-Path $Sidecar 'runtime'
Copy-Item -LiteralPath (Join-Path $Built '_internal') -Destination $Target -Recurse -Force
Copy-Item -LiteralPath (Join-Path $Built 'space-preview.exe') -Destination $Target -Force
