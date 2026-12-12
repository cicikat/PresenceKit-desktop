"""Local PK16 Three.js fixture worker. Never accepts a project, URL, or source."""
import json
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from workbench import Workbench

ORIGIN = "http://127.0.0.1:18743"
HTML = """<!doctype html><html lang="en"><meta charset="utf-8">
<title>PK16 / Trusted Three.js preview</title><link rel="stylesheet" href="/fixture.css">
<body><h1>Trusted Three.js preview</h1><p>Only this synthetic fixture runs.</p>
<button id="turn" disabled>Rotate object</button><p id="state">Loading</p>
<div id="viewport"></div><script type="module" src="/scene.js"></script></body></html>"""
SCENE = """
import * as THREE from '/three.js';
const renderer = new THREE.WebGLRenderer({antialias:true, preserveDrawingBuffer:true});
renderer.setSize(320, 200, false);
document.getElementById('viewport').append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141e31);
const camera = new THREE.PerspectiveCamera(38, 1.6, 0.1, 30);
camera.position.set(2, 1.5, 4);
camera.lookAt(0, 0, 0);
const box = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.8, 0.7), [
  0xff7350, 0xefe098, 0xe3bfff, 0xce664c, 0x65dcb4, 0x6ca5ff
].map(color => new THREE.MeshBasicMaterial({color})));
scene.add(box);
const draw = () => renderer.render(scene, camera);
draw();
const state = document.getElementById('state');
state.textContent = 'Ready / r' + THREE.REVISION;
const button = document.getElementById('turn');
button.disabled = false;
button.addEventListener('click', () => {
  box.rotation.x += 0.8; box.rotation.y += 1.4;
  draw();
  state.textContent = 'Rotated / r' + THREE.REVISION;
});
"""
CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; form-action 'none'; "
    "frame-ancestors 'none'; base-uri 'none'; sandbox allow-scripts allow-same-origin"
)


class Fixture(Workbench):
    def __init__(self, mode):
        super().__init__()
        self.mode = mode
        self.scene = {
            "inspect": SCENE,
            "missing": "import '/missing.js';",
            "error": "throw new Error('synthetic scene failure');",
            "timeout": "document.body.dataset.stall='started'; for (;;) {}",
        }[mode]
        self.denied = []

    def route(self, route):
        request = route.request
        target = urlsplit(request.url)
        if (f"{target.scheme}://{target.netloc}" != ORIGIN or request.method != "GET"
                or target.query or target.fragment):
            self.denied.append("off-fixture")
            return route.abort("blockedbyclient")
        if target.path == "/fixture" and request.resource_type == "document":
            mime, data = "text/html", HTML
        elif target.path == "/fixture.css" and request.resource_type == "stylesheet":
            mime, data = "text/css", "body { line-height: 24px; } canvas { position: absolute; left: 10px; top: 160px; display: block; }"
        elif target.path == "/scene.js" and request.resource_type == "script":
            mime, data = "text/javascript", self.scene
        elif target.path == "/three.js" and request.resource_type == "script":
            mime, data = "text/javascript", self.three
        elif target.path == "/missing.js" and request.resource_type == "script":
            self.note("resource_404", "missing preview dependency")
            return route.fulfill(status=404, body="", content_type="text/javascript")
        else:
            self.denied.append("unlisted")
            return route.abort("blockedbyclient")
        route.fulfill(status=200, body=data, content_type=mime, headers={
            "Content-Security-Policy": CSP, "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
        })
        if target.path == "/scene.js" and self.mode == "timeout":
            print("renderer-start", flush=True)

    def run(self, mode):
        from pathlib import Path
        from playwright.sync_api import Error
        self.three = (Path(__file__).resolve().parent / ".preview-runtime" / "three.js").read_bytes()
        self.runtime = sync_playwright().start()
        self.browser = self.runtime.chromium.launch(headless=True, chromium_sandbox=True, args=[
            "--no-proxy-server", "--disable-background-networking", "--disable-extensions",
            "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        self.context = self.browser.new_context(service_workers="block", accept_downloads=False,
                                                viewport={"width": 460, "height": 400})
        self.context.route("**/*", self.route)
        self.context.route_web_socket("**/*", lambda socket: socket.close())
        self.context.add_init_script("""for (const name of [
            'RTCPeerConnection','webkitRTCPeerConnection','showOpenFilePicker',
            'showSaveFilePicker','showDirectoryPicker','open']) {
          Object.defineProperty(globalThis, name, {value:undefined});
        }""")
        self.page = self.context.new_page()
        self.page.on("console", self.console)
        self.page.on("pageerror", lambda error: self.note("pageerror", error))
        self.page.on("download", lambda download: download.cancel())
        self.page.on("popup", lambda popup: popup.close())
        self.page.on("dialog", lambda dialog: dialog.dismiss())

        self.page.goto(ORIGIN + "/fixture", timeout=0 if mode == "timeout" else 8_000)
        if mode in {"missing", "error"}:
            assert self.page.locator("#turn").is_disabled() and not self.page.locator("canvas").count()
            kind = "resource_404" if mode == "missing" else "pageerror"
            assert any(item["kind"] == kind for item in self.messages), self.messages
            return {"view": "original", "reason": kind}

        import hashlib
        import io
        from PIL import Image, ImageChops

        def frame():
            data = self.page.locator("canvas").screenshot(timeout=3_000, scale="css")
            image = Image.open(io.BytesIO(data)).convert("RGB")
            assert image.size == (320, 200), image.size
            bg = image.getpixel((0, 0))
            foreground = sum(n for n, color in image.getcolors(64_001) if color != bg)
            assert 1_000 < foreground < 50_000, foreground
            return hashlib.sha256(data).hexdigest(), foreground, image

        first_view = self.snapshot(1)
        assert "Ready / r" in first_view["text"] and len(first_view["elements"]) == 1, first_view
        before, pixels_before, first = frame()
        self.refs[first_view["elements"][0]["ref"]].click(timeout=3_000)
        assert "Rotated / r" in self.snapshot(2)["text"]
        after, pixels_after, second = frame()
        changed = sum(1 for px in ImageChops.difference(first, second).getdata() if any(px))
        assert changed > 1_000 and before != after, changed

        probes = self.page.evaluate("""async () => {
            const denied = async url => {try {await fetch(url); return false} catch {return true}};
            const unavailable = ['__TAURI__','__TAURI_INTERNALS__','require','process',
               'showOpenFilePicker','showSaveFilePicker','showDirectoryPicker','RTCPeerConnection',
               'open'].every(key => globalThis[key] === undefined);
            return {unavailable, host:await denied('/api/settings'),
                 web:await denied('https://example.invalid/test'),
                 file:await denied('file:///PK16-synthetic-no-such-file.txt')};
        }""")
        assert all(probes.values()), probes
        for target, reason in [(ORIGIN + "/api/settings", "unlisted"),
                               ("http://127.0.0.1:18744/not-a-server", "off-fixture")]:
            try:
                self.page.goto(target, timeout=3_000)
            except Error:
                assert self.denied[-1] == reason, self.denied
            else:
                raise AssertionError("out-of-fixture navigation unexpectedly loaded")
        return {"view": "fixture", "revision": first_view["text"].split("Ready / r")[1],
                "frames": [before, after], "foreground_pixels": [pixels_before, pixels_after],
                "changed_pixels": changed, "guards": probes, "routing_denied": self.denied}


def main():
    # Parent assigns the Windows process tree to its kill-on-close job before
    # providing this one fixed mode. There is no user-authored or native IPC.
    mode = input().strip()
    fixture = Fixture(mode)
    try:
        result = fixture.run(mode)
    finally:
        fixture.close()
    print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
