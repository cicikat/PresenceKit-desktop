"""Windows JSONL acceptance: source or packaged worker, one Chromium at a time."""
import argparse
import base64
import io
import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import tempfile
import threading

from PIL import Image, ImageChops
import win32api
import win32job

ROOT = Path(__file__).resolve().parents[1]
SCENE = """
import * as T from 'three';
import {tell} from './模块.js';
const bar=document.querySelector('#bar');
bar.style.background=tell(T.REVISION);
const probe=document.createElement('canvas').getContext('webgl2');
if (!probe) {
  bar.style.background='#eecc10';
  document.querySelector('button').onclick=()=>{bar.style.background='#d42ce0';};
} else {
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  const r = new T.WebGLRenderer({preserveDrawingBuffer:true}); r.setSize(320,170,false);
  const scene = new T.Scene(); scene.background = new T.Color(0x192638);
  const cam = new T.PerspectiveCamera(35,320 / 170,.1,30); cam.position.z=4;
  const mesh = new T.Mesh(new T.BoxGeometry(1.4,.8,.6),new T.MeshBasicMaterial({color:0xe07752}));
  scene.add(mesh);
  document.body.append(r.domElement);
  const draw = () => r.render(scene,cam); draw();
  document.querySelector('button').onclick=()=>{mesh.rotation.set(.4,.9,.3); draw();};
}
"""
HTML = """<!doctype html><title>Synthetic space</title><link rel=stylesheet href="./样式.css">
<div id=bar></div><button>Rotate</button><script type=module src="./app.js"></script>"""
MODULE = """
export function tell(rev) {
 if (rev !== window.THREE?.REVISION || !rev) throw Error('three globals are missing');
 if ([window.__TAURI__, window.__TAURI_INTERNALS__, window.require, window.process, window.RTCPeerConnection,
       window.WebSocket, window.WebTransport, window.open, navigator.clipboard,
       document.execCommand, window.showOpenFilePicker].some(v => v !== undefined))
   throw Error('unexpected privileged API');
 return '#14bd83';
}
"""


def packet(html, **extra):
    return {"op":"open", "entry":"index.html", "width":320, "height":240,
            "files":{"index.html":html, **extra}}


class Session:
    def __init__(self, command, packaged):
        self.command = command
        self.packaged = packaged

    def __enter__(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="pk16-space-probe-")
        env = {k:v for k,v in os.environ.items() if k.lower() in {
            "systemroot", "path", "playwright_browsers_path", "windir"
        }}
        for key in ("HOME","USERPROFILE","APPDATA","LOCALAPPDATA","TEMP","TMP"):
            env[key] = self.tmp.name
        if self.packaged:
            env["PLAYWRIGHT_BROWSERS_PATH"] = "0"
        self.job = win32job.CreateJobObject(None, "")
        limits = win32job.QueryInformationJobObject(self.job, win32job.JobObjectExtendedLimitInformation)
        limits["BasicLimitInformation"]["LimitFlags"] |= win32job.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        win32job.SetInformationJobObject(self.job, win32job.JobObjectExtendedLimitInformation, limits)
        self.child = subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env)
        handle = win32api.OpenProcess(0x0001 | 0x0100, False, self.child.pid)
        try:
            win32job.AssignProcessToJobObject(self.job, handle)
        finally:
            handle.Close()
        self.output = queue.Queue()
        def read():
            for line in self.child.stdout:
                self.output.put(line)
            self.output.put(None)
        threading.Thread(target=read, daemon=True).start()
        return self

    def run(self, value):
        self.child.stdin.write((json.dumps(value) + "\n").encode())
        self.child.stdin.flush()
        line = self.output.get(timeout=15)
        assert line is not None, "worker exited without an IPC result"
        return json.loads(line)

    def __exit__(self, *_):
        try:
            if self.child.poll() is None:
                self.child.stdin.write(b'{"op":"close"}\n')
                self.child.stdin.flush()
                self.child.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            pass
        finally:
            self.job.Close()
            self.child.wait(timeout=4)
            self.tmp.cleanup()


def frame(out):
    assert out.get("ok") is True, out
    assert (out["width"], out["height"]) == (320, 240)
    image = Image.open(io.BytesIO(base64.b64decode(out["jpeg"], validate=True)))
    assert image.format == "JPEG" and image.size == (320, 240)
    return image.convert("RGB")


def accept(command, packaged, allow_missing_webgl):
    def session():
        return Session(command, packaged)

    with session() as proc:
        first = frame(proc.run(packet(HTML, **{
            "app.js":SCENE, "模块.js":MODULE,
            "样式.css":"html,body{margin:0}#bar{width:100%;height:24px;background:red}"
                    "button{width:100px;height:26px} canvas{display:block}",
        })))
        pixel = first.getpixel((30, 12))
        if pixel[0] > 180 and pixel[1] > 150 and pixel[2] < 70:
            assert allow_missing_webgl, "Chromium has no default-safe WebGL2"
            updated = frame(proc.run({"op":"click", "x":50, "y":36})).getpixel((30, 12))
            assert updated[0] > 160 and updated[1] < 75 and updated[2] > 160, updated
            print("no default-safe WebGL2 on this runner; local JS/CSS, Three imports and DOM click passed")
        else:
            assert pixel[1] > 155 and pixel[0] < 50 and pixel[2] > 85, pixel
            crop = (0, 52, 320, 218)
            rendered = first.crop(crop)
            orange = sum(r > g + 35 and g > b + 20 for r,g,b in rendered.get_flattened_data())
            assert orange > 1500, orange
            after = frame(proc.run({"op":"click", "x":50, "y":36})).crop(crop)
            changed = sum(max(pixel) > 24 for pixel in ImageChops.difference(rendered, after).get_flattened_data())
            assert changed > 1200, changed
            print(f"three: {orange} mesh pixels; {changed} pixels visibly changed; global + bare import + local JS/CSS passed")

    with session() as proc:
        letter = ("<!doctype html><style>body{margin:0} p{height:90px;margin:0}"
                  "footer{height:140px;background:#3032fa}</style><h1>Short letter</h1>"
                  + "<p>Synthetic text</p>" * 22 + "<footer>Letter end</footer>")
        before = frame(proc.run(packet(letter)))
        assert before.getpixel((12, 220))[2] < 10 or before.getpixel((12, 220))[0] > 140
        for _ in range(3):
            after = frame(proc.run({"op":"wheel","x":220,"y":120,"dy":1450}))
        r, g, b = after.getpixel((12, 220))
        assert b > 180 and r < 75 and g < 85, (r,g,b)
        print("long letter: wheel delivered; visible final marker")

    cases = [
        ("invalid_manifest", packet("x", **{"../escape.js":"x"})),
        ("preview_too_large", packet("z" * (1024 * 1024 + 1))),
        ("missing_dependency", packet("<script src='./missing.js'></script>")),
        ("script_error", packet("<script>throw Error('synthetic failure details')</script>")),
        ("policy_denied", packet("<script src='https://example.invalid/synthetic.js'></script>")),
        ("policy_denied", packet("<img src='file:///nonexistent-synthetic-test.txt'>")),
        ("policy_denied", packet("<script>fetch('http://127.0.0.1:9/api/never').catch(()=>{})</script>")),
    ]
    for error, value in cases:
        with session() as proc:
            out = proc.run(value)
            assert out == {"ok":False, "error":error}, (error, value["files"]["index.html"][:90], out.get("error"))
    print(f"{len(cases)} manifest, loading, runtime and policy fallbacks passed")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--packaged", action="store_true")
    cli.add_argument("--allow-missing-webgl", action="store_true", help="Hosted runner capability only")
    args = cli.parse_args()
    command = ([str(ROOT / "browser-sidecar/runtime/space-preview.exe")] if args.packaged
               else [sys.executable, "-I", str(ROOT / "browser-sidecar/space_preview.py")])
    accept(command, args.packaged, args.allow_missing_webgl)
