# PK16C: offline Windows HTML/JS preview worker

This executable receives a selected text snapshot from the native client. It
never opens project paths, starts a project server, runs shell commands, or
routes author calls to the host. The preview signal is a bounded JPEG only.
On a worker/policy error the client should show safe static/original content
rather than retry the project inside a host WebView.

## Build and test

From this checkout with lockfile-installed npm dependencies:

~~~powershell
./scripts/build-space-preview.ps1
python scripts/check-space-preview.py --packaged
~~~

The build leaves browser-sidecar/runtime/space-preview.exe and its adjacent
_internal directory; both must be installed together under the native client's
browser-workbench resource directory. A build may fetch the pinned packaging
tools and Playwright browser once; the worker never installs anything. The
optional -UseInstalled switch selects an existing Python toolchain with pinned
PyInstaller + Playwright and its local browser bundle. Do not distribute the
worker or dependencies from an untrusted location.

For source-only debugging, use Python with Playwright and locally installed
Chromium, run node scripts/build-space-preview-runtime.mjs once and then
python scripts/check-space-preview.py. The tests use Pillow and pywin32.
If an enclosing execution sandbox blocks the Chromium sandbox, fail closed,
not with a --no-sandbox launch. The Windows regression creates isolated
temporary profiles and runs one Chromium context at a time.

## IPC and bounds

One UTF-8 JSON line per packet. First packet has op=open, entry, files, width,
height; the first frame is returned on success. Supported follow-ups are frame,
click (x,y), wheel (x,y,dy), key (key), and close (no reply). Response is
{ok:true,jpeg,width,height} or {ok:false,error}. After any error the worker
terminates. All styles, modules and assets must be in the named text snapshot
(max 32 flat files and 1 MiB including names). Supported types are HTML/HTM,
CSS, JS/MJS, and JSON. Ordinary classic scripts, inline handlers, local
modules, bare three and window.THREE use the fixed offline Three core. No
external dependencies, add-ons, eval, network loaders, binary assets, data
images, filesystem calls, clipboard, service workers or arbitrary bridges.

A cross-origin outer frame confines script navigation. Chromium is sandboxed
with a temporary browser profile, offline Playwright context, scoped CSP and
routing, WebSocket/worker/WebRTC blocks, a deny proxy/fixed resolver, and
no downloads or browser file chooser. No external origin is served. These
controls are not an OS-wide packet filter or proof against browser
vulnerabilities. The native client is responsible for verified installation,
bounded pipes/JPEG validation, isolated process environment and a Windows
Job Object for hard time, memory and descendant limits. The development IPC
test is not a substitute for verification of native UI and installer binding.
