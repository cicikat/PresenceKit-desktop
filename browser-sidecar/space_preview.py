"""Windows space preview JSONL worker. Only bounded text in and JPEG out."""
import base64
import json
from pathlib import Path
import re
import sys
import unicodedata
from urllib.parse import quote, unquote

from playwright.sync_api import Error as BrowserError, sync_playwright

HOST = "https://frame.preview.invalid"
PROJECT = "https://project.preview.invalid"
HOST_PAGE = HOST + "/frame"
RUNTIME = (Path(sys._MEIPASS) / "space-preview-runtime" if hasattr(sys, "_MEIPASS")
           else Path(__file__).resolve().parent / ".preview-runtime" / "space")
MIME = {"html": "text/html", "htm": "text/html", "css": "text/css",
        "js": "text/javascript", "mjs": "text/javascript", "json": "application/json"}
VENDORS = {"/@trusted/three.mjs": "three.mjs", "/@trusted/three-global.js": "three-global.js"}
CSP = ("default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
       "connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; "
       "frame-ancestors " + HOST + "; sandbox allow-scripts allow-same-origin")
PERMISSIONS = ", ".join(name + "=()" for name in (
    "autoplay", "camera", "clipboard-read", "clipboard-write", "display-capture",
    "fullscreen", "geolocation", "hid", "microphone", "midi", "payment",
    "publickey-credentials-get", "screen-wake-lock", "serial", "usb", "web-share"))
INIT = """(() => {
  const deny = (object, key) => Object.defineProperty(object, key, {
    value: undefined, writable: false, configurable: false
  });
  for (const key of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel',
    'WebTransport','WebSocket','SharedWorker','Worker','open','showOpenFilePicker',
    'showSaveFilePicker','showDirectoryPicker','queryLocalFonts','print']) deny(globalThis, key);
  deny(Document.prototype, "execCommand");
  for (const key of ['clipboard','credentials','usb','serial','hid','bluetooth',
    'mediaDevices','serviceWorker','storage','sendBeacon','share','getGamepads']) deny(navigator, key);
})();"""
SETUP = ('<meta charset="utf-8"><script type="importmap">'
         '{"imports":{"three":"/@trusted/three.mjs"}}</script>'
         '<script src="/@trusted/three-global.js"></script>')
KEYS = {"ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Enter",
        "Escape", "PageUp", "PageDown", "Home", "End", "Space", "Backspace"}


class Failure(Exception):
    """A fixed error code; do not return document contents."""


def require(condition, code="invalid_packet"):
    if not condition:
        raise Failure(code)


def suffix(name):
    return name.rsplit(".", 1)[-1].lower() if "." in name else ""


def plain_name(name):
    return (isinstance(name, str) and 1 <= len(name) <= 96 and name == name.strip()
            and not name.startswith(".") and name == unicodedata.normalize("NFC", name)
            and not any(c in '/\\%?#:@<>"|*' or unicodedata.category(c).startswith("C") for c in name)
            and suffix(name) in MIME)


def manifest(packet):
    require(set(packet) == {"op", "entry", "files", "width", "height"})
    entry, files, width, height = (packet[k] for k in ("entry", "files", "width", "height"))
    require(type(width) is int and 320 <= width <= 1440 and type(height) is int and 240 <= height <= 1080)
    require(isinstance(files, dict) and 1 <= len(files) <= 32, "invalid_manifest")
    require(plain_name(entry) and suffix(entry) in {"html", "htm"} and entry in files, "invalid_manifest")
    used = set()
    total = 0
    for name, data in files.items():
        require(plain_name(name) and name.casefold() not in used and isinstance(data, str), "invalid_manifest")
        used.add(name.casefold())
        try:
            total += len(name.encode("utf-8")) + len(data.encode("utf-8"))
        except UnicodeError:
            raise Failure("invalid_manifest") from None
        require(total <= 1024 * 1024, "preview_too_large")
    return entry, files, width, height


def decorate(html):
    html = html.removeprefix("\ufeff")
    doctype = re.match(r"\s*<!doctype html\s*>", html, re.I)
    end = doctype.end() if doctype else 0
    return html[:end] + ("" if end else "<!doctype html>") + SETUP + html[end:]


class Preview:
    def __init__(self):
        self.runtime = self.browser = self.context = self.page = None
        self.failed = None
        self.opened = False

    def fail(self, code):
        if self.failed is None:
            self.failed = code

    def reply(self, route, data, mime, csp):
        route.fulfill(body=data, content_type=mime + "; charset=utf-8", headers={
            "Cache-Control": "no-store", "Content-Security-Policy": csp,
            "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
            "Permissions-Policy": PERMISSIONS,
        })

    def route(self, route):
        req = route.request
        if (req.url == HOST_PAGE and req.resource_type == "document" and req.method == "GET"
                and req.frame.parent_frame is None and not self.opened):
            src = PROJECT + "/" + quote(self.entry, safe="")
            host = ('<!doctype html><meta charset=utf-8><title>Space preview</title>'
                    '<style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style>'
                    '<iframe sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer" src="'
                    + src + '"></iframe>')
            self.reply(route, host, MIME["html"],
                       "default-src 'none'; style-src 'unsafe-inline'; frame-src " + PROJECT +
                       "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
            return
        if req.method != "GET" or not req.url.startswith(PROJECT + "/"):
            self.fail("policy_denied")
            return route.abort("blockedbyclient")
        raw = req.url[len(PROJECT):]
        if raw in self.vendor and req.resource_type == "script":
            self.reply(route, self.vendor[raw], MIME["js"], CSP)
            return
        try:
            name = unquote(raw[1:], errors="strict")
        except UnicodeError:
            name = ""
        if not plain_name(name):
            self.fail("policy_denied")
            return route.abort("blockedbyclient")
        ext = suffix(name)
        if ext in {"html", "htm"} and (req.resource_type != "document" or req.frame.parent_frame is None):
            self.fail("policy_denied")
            return route.abort("blockedbyclient")
        if name not in self.files:
            self.fail("missing_dependency")
            return route.fulfill(status=404, body="")
        value = self.files[name]
        self.reply(route, decorate(value) if ext in {"html", "htm"} else value, MIME[ext], CSP)

    def open(self, packet):
        self.entry, self.files, self.width, self.height = manifest(packet)
        try:
            self.vendor = {url: (RUNTIME / name).read_bytes() for url, name in VENDORS.items()}
        except OSError:
            raise Failure("runtime_unavailable") from None
        self.runtime = sync_playwright().start()
        self.browser = self.runtime.chromium.launch(chromium_sandbox=True, headless=True, timeout=8_000,
            ignore_default_args=["--enable-unsafe-swiftshader"],
            args=["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>",
                  "--host-resolver-rules=MAP * ~NOTFOUND", "--disable-dns-prefetch", "--disable-quic",
                  "--disable-background-networking", "--disable-extensions", "--no-pings",
                  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"])
        self.context = self.browser.new_context(viewport={"width": self.width, "height": self.height},
            accept_downloads=False, service_workers="block", permissions=[], offline=True)
        self.context.route("**/*", self.route)
        self.context.route_web_socket("**/*", lambda socket: (self.fail("policy_denied"), socket.close()))
        self.context.add_init_script(INIT)
        self.page = self.context.new_page()
        self.page.set_default_timeout(4_000)
        self.page.on("pageerror", lambda _: self.fail("script_error"))
        self.page.on("console", self.console)
        self.page.on("popup", lambda popup: (self.fail("policy_denied"), popup.close()))
        self.page.on("download", lambda download: (self.fail("policy_denied"), download.cancel()))
        self.page.on("dialog", lambda dialog: dialog.dismiss())
        self.page.on("filechooser", lambda _: self.fail("policy_denied"))
        self.page.goto(HOST_PAGE, wait_until="load", timeout=8_000)
        self.opened = True
        # Allow initial layout and modules to settle once, never delay input frames.
        self.page.wait_for_timeout(90)

    def console(self, message):
        if message.type == "error" and any(marker in message.text.lower() for marker in (
                "content security policy", "not allowed to load local resource", "unsafe attempt to load url")):
            self.fail("policy_denied")

    def frame(self):
        require(self.page.url == HOST_PAGE, "policy_denied")
        require(len(self.page.frames) == 2 and self.page.frames[1].url.startswith(PROJECT + "/"),
                self.failed or "policy_denied")
        if self.failed:
            raise Failure(self.failed)
        raw = self.page.screenshot(type="jpeg", quality=65, timeout=4_000, scale="css")
        if self.failed:
            raise Failure(self.failed)
        require(0 < len(raw) <= 1024 * 1024 and raw[:2] == b"\xff\xd8", "frame_unavailable")
        return {"ok": True, "jpeg": base64.b64encode(raw).decode("ascii"), "width": self.width, "height": self.height}

    def act(self, packet):
        op = packet["op"]
        if op == "frame":
            require(set(packet) == {"op"})
        elif op in {"click", "wheel"}:
            fields = {"op", "x", "y"} | ({"dy"} if op == "wheel" else set())
            require(set(packet) == fields)
            x, y = packet["x"], packet["y"]
            require(type(x) is int and type(y) is int and 0 <= x < self.width and 0 <= y < self.height)
            if op == "click":
                self.page.mouse.click(x, y)
            else:
                dy = packet["dy"]
                require(type(dy) is int and -2000 <= dy <= 2000)
                self.page.mouse.move(x, y)
                self.page.mouse.wheel(0, dy)
        elif op == "key":
            require(set(packet) == {"op", "key"} and isinstance(packet["key"], str))
            key = packet["key"]
            require(key in KEYS or bool(re.fullmatch(r"[A-Za-z0-9]", key)))
            self.page.keyboard.press(key)
        else:
            raise Failure("invalid_packet")
        return self.frame()

    def close(self):
        if self.browser:
            self.browser.close()
        if self.runtime:
            self.runtime.stop()


def unique_fields(pairs):
    output = {}
    for key, value in pairs:
        require(key not in output)
        output[key] = value
    return output


def emit(value):
    sys.stdout.write(json.dumps(value, ensure_ascii=True, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def main():
    preview = Preview()
    try:
        while True:
            maximum = 7 * 1024 * 1024 if not preview.opened else 4096
            line = sys.stdin.buffer.readline(maximum + 1)
            if not line:
                return
            require(len(line) <= maximum and line.endswith(b"\n"))
            packet = json.loads(line.decode("utf-8"), object_pairs_hook=unique_fields)
            require(isinstance(packet, dict) and isinstance(packet.get("op"), str))
            if packet == {"op": "close"}:
                return
            if not preview.opened:
                require(packet["op"] == "open")
                preview.open(packet)
                emit(preview.frame())
            else:
                emit(preview.act(packet))
    except Failure as error:
        emit({"ok": False, "error": str(error)})
    except (UnicodeError, ValueError, RecursionError):
        emit({"ok": False, "error": "invalid_packet"})
    except BrowserError:
        emit({"ok": False, "error": preview.failed or ("render_failed" if preview.opened else "runtime_unavailable")})
    except Exception:
        emit({"ok": False, "error": "render_failed"})
    finally:
        try:
            preview.close()
        except Exception:
            pass


if __name__ == "__main__":
    main()
