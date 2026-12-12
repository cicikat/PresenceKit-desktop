"""Run the Windows PK16 fixture inspector with an out-of-browser time limit."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time

import win32api
import win32job


def run(mode, timeout):
    worker = Path(__file__).resolve().parents[1] / "browser-sidecar" / "pk16_three_fixture.py"
    job = win32job.CreateJobObject(None, "")
    config = win32job.QueryInformationJobObject(job, win32job.JobObjectExtendedLimitInformation)
    config["BasicLimitInformation"]["LimitFlags"] |= win32job.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    win32job.SetInformationJobObject(job, win32job.JobObjectExtendedLimitInformation, config)
    allowed = {"systemroot", "path", "localappdata", "temp", "tmp", "playwright_browsers_path"}
    env = {k: v for k, v in os.environ.items() if k.lower() in allowed}
    started = time.monotonic()
    proc = None
    try:
        proc = subprocess.Popen([sys.executable, "-E", "-s", str(worker)], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                cwd=worker.parent, env=env)
        handle = win32api.OpenProcess(0x0001 | 0x0100, False, proc.pid)
        try:
            win32job.AssignProcessToJobObject(job, handle)
        finally:
            handle.Close()
        try:
            out, err = proc.communicate((mode + "\n").encode(), timeout=max(0.1, timeout - (time.monotonic() - started)))
        except subprocess.TimeoutExpired as expired:
            win32job.TerminateJobObject(job, 1)
            completed, _ = proc.communicate(timeout=3)
            if mode != "timeout" or b"renderer-start" not in completed:
                raise RuntimeError(f"{mode}: deadline before the expected renderer phase") from expired
            stop = time.monotonic() + 2
            while win32job.QueryInformationJobObject(job, win32job.JobObjectBasicAccountingInformation)["ActiveProcesses"]:
                if time.monotonic() >= stop:
                    raise RuntimeError("fixture process tree did not shut down")
                time.sleep(.02)
            return {"view": "original", "reason": "deadline", "tree_killed": True,
                    "elapsed_ms": round((time.monotonic() - started) * 1_000)}
        if proc.returncode:
            raise RuntimeError(f"{mode}: worker failed: {err.decode(errors='replace')[:1800]}")
        return json.loads(out)
    finally:
        job.Close()
        if proc is not None and proc.poll() is None:
            proc.kill()
            proc.wait(timeout=3)


def main():
    if sys.argv[1:] == ["--inspect"]:
        try:
            result = run("inspect", 20)
        except Exception:
            # No alternative renderer, offline dependency download, or unsandboxed launch.
            result = {"view": "original", "reason": "inspection_unavailable"}
        print(json.dumps(result))
        return
    if sys.argv[1:]:
        raise SystemExit("Usage: check-pk16-three-fixture.py [--inspect]")
    for mode, seconds, reason in [
        ("inspect", 20, None), ("missing", 15, "resource_404"),
        ("error", 15, "pageerror"), ("timeout", 6, "deadline"),
    ]:
        result = run(mode, seconds)
        assert result.get("reason") == reason and result.get("view") == (
            "original" if reason else "fixture"), (mode, result)
        print(json.dumps({"fixture": mode, **result}))


if __name__ == "__main__":
    main()
