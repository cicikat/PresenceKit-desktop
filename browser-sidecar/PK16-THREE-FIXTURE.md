# PK16B Windows Three.js fixture inspector

This is a development-only sidecar demo with one built-in synthetic scene. It is
not a Tauri view, mobile feature, packaged inspector, or general project renderer.
Space/notes and user files are not inputs. It does not grant character-written
JavaScript execution or change any host WebView settings.

From this desktop checkout, with the npm lockfile dependencies installed and
Python with Playwright, Pillow, and pywin32 available:

~~~powershell
node scripts/build-preview-runtime.mjs
python -m playwright install chromium  # one-time tooling setup if missing
python scripts/check-pk16-three-fixture.py          # full regression; fails if any evidence is absent
python scripts/check-pk16-three-fixture.py --inspect # only the fixed built-in scene; fail-closed status
~~~

A successful inspection uses the Three.js core bundle built offline from the
desktop lockfile by the existing workbench tool. It prints inspected revision,
two screenshot hashes, actual foreground pixel counts, and pixels changed after
clicking **Rotate object** using the existing workbench locator snapshot. Images
stay in memory. The regression also exercises a dependency that genuinely
returns 404, a page exception and a browser renderer that stops responding. The
supervisor kills the last renderer at a six-second wall-clock deadline and
verifies the Windows Job Object has no live members.

The result `view: original` means the inspection was unavailable and the
caller should preserve the original view; this demo does not open user content
or provide the application's original-item UI.

Isolation: short-lived Chromium profile, Chromium sandbox explicitly enabled,
no hostname resolution outside the intercepted origin, allowlisted synthetic
HTTP responses only (not a listening server), no WebSocket relay, restrictive
CSP, no file picker/downloads, no host bridge and no custom manifest, runtime
path, URL or source arguments. The check probes failed external, host-API
and file access, and verifies navigation outside the fixed route is rejected.
The supervisor puts the process in a kill-on-close Windows Job Object before
sending a fixture mode. If the browser sandbox cannot start (for example inside
a conflicting outer shell sandbox), the inspection stays unavailable; do not
turn the Chromium sandbox off. The synthetic renderer uses SwiftShader; this
does not verify hardware GPU behavior, OS-wide egress isolation, or support for
untrusted content. Additional rendering must not be enabled based on this demo.
