@echo off
cd /d "%~dp0"
rem Reuse the local sidecar toolchain only when the preview bundle is missing.
if not exist "browser-sidecar\runtime\space-preview.exe" goto prepare_preview
if not exist "browser-sidecar\runtime\_internal\space-preview-runtime\three.mjs" goto prepare_preview
if exist "browser-sidecar\runtime\_internal\playwright\driver\package\.local-browsers\chromium_headless_shell-*" goto launch
:prepare_preview
if not exist "browser-sidecar\.venv\Scripts\python.exe" goto preview_missing
powershell.exe -NoProfile -File "scripts\build-space-preview.ps1" -UseInstalled -Python ".\browser-sidecar\.venv\Scripts\python.exe"
if not errorlevel 1 goto launch
:preview_missing
echo Interactive preview unavailable. See browser-sidecar\PK16-SPACE-PREVIEW.md
:launch
call npm.cmd run tauri dev
pause