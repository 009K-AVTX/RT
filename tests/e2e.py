"""End-to-end test: server + agent + a simulated technician window.

Starts its own server on a free port with a throwaway database, so it never
touches real data. Works on Windows, macOS and Linux.

    python tests/e2e.py                       # agent from source, demo screen
    python tests/e2e.py --agent dist/rt-agent-linux   # test a built connector
    python tests/e2e.py --real-screen         # capture the real screen instead of the demo

Needs the server's and the agent's requirements installed in the running Python.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IS_WINDOWS = sys.platform == "win32"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Api:
    def __init__(self, base: str) -> None:
        self.base = base
        self.token: str | None = None

    def __call__(self, method: str, path: str, body: dict | None = None):
        req = urllib.request.Request(
            self.base + path, method=method,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {self.token}"} if self.token else {})})
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read())


def check(cond: bool, what: str, failures: list[str]) -> None:
    print(("  PASS  " if cond else "  FAIL  ") + what, flush=True)
    if not cond:
        failures.append(what)


async def reconnect_checks(base: str, api, failures: list[str]) -> None:
    """A support-session connector that drops off the network and comes back before the
    server noticed must be let back in; a different computer with the same code must not."""
    from websockets.asyncio.client import connect
    from websockets.exceptions import ConnectionClosed

    code = api("POST", "/api/sessions", {"name": "E2E reconnect"})["code"]
    url = base.replace("http", "ws", 1) + "/api/ws/agent"

    async def hello(ws, instance: str) -> dict:
        await ws.send(json.dumps({"type": "hello", "version": "e2e", "info": {"hostname": "e2e"},
                                  "code": code, "instance": instance}))
        return json.loads(await asyncio.wait_for(ws.recv(), 10))

    async with connect(url) as first:  # stays open: the "dead" connection the server still holds
        check((await hello(first, "run-a")).get("type") == "welcome", "reconnect: first connection accepted", failures)
        async with connect(url) as other:
            r = await hello(other, "run-b")
            check(r.get("type") == "error", "reconnect: another computer with the same code is refused", failures)
        async with connect(url) as again:
            r = await hello(again, "run-a")
            check(r.get("type") == "welcome", "reconnect: the same connector is let back in", failures)
            try:
                await asyncio.wait_for(first.recv(), 5)
                closed = False
            except ConnectionClosed:
                closed = True
            except asyncio.TimeoutError:
                closed = False
            check(closed, "reconnect: the stale connection is closed", failures)


async def technician_window(base_ws: str, sid: int, token: str, results: dict) -> None:
    from websockets.asyncio.client import connect

    term_cmd = 'Write-Output ("TERM_" + (40+2))\r' if IS_WINDOWS else "echo TERM_$((40+2))\r"
    async with connect(f"{base_ws}/api/ws/operator/{sid}", max_size=None) as ws:
        await ws.send(json.dumps({"type": "auth", "token": token}))
        results.update(frames=0, term="", types=[])
        deadline = time.time() + 40
        sent = False
        while time.time() < deadline:
            try:
                m = await asyncio.wait_for(ws.recv(), 2)
            except asyncio.TimeoutError:
                continue
            if isinstance(m, bytes):
                results["frames"] += 1
                results["size"] = struct.unpack("<HH", m[1:5])
                if not sent:
                    sent = True
                    for code in ("KeyH", "KeyI"):
                        await ws.send(json.dumps({"type": "key", "action": "down", "code": code}))
                        await ws.send(json.dumps({"type": "key", "action": "up", "code": code}))
                    await ws.send(json.dumps({"type": "mouse", "action": "move", "x": 0.25, "y": 0.75}))
                    await ws.send(json.dumps({"type": "fs_list", "path": "", "req": "r1"}))
                    await ws.send(json.dumps({"type": "term_open", "term": "t1", "cols": 80, "rows": 24}))
                    await asyncio.sleep(1.5)
                    await ws.send(json.dumps({"type": "term_input", "term": "t1", "data": term_cmd}))
                    await ws.send(json.dumps({"type": "chat", "text": "hello from tech"}))
                    # A support session (not an always-connected computer) cannot hide the screen.
                    await ws.send(json.dumps({"type": "privacy", "on": True}))
                continue
            msg = json.loads(m)
            if msg["type"] == "term_output":
                results["term"] += msg["data"]
            elif msg["type"] == "privacy":
                results["privacy"] = msg
            elif msg["type"] == "fs_list_result":
                results["fs_entries"] = len(msg["entries"])
            else:
                results["types"].append(msg["type"])
            if results.get("fs_entries") is not None and "TERM_42" in results["term"] and "privacy" in results:
                break


async def run(args) -> int:
    failures: list[str] = []
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    data = tempfile.mkdtemp(prefix="rt-e2e-")
    # RT_WEB_DIST: an empty folder, so the test never depends on a local web/dist.
    env = {**os.environ, "RT_DATA_DIR": data, "RT_WEB_DIST": os.path.join(data, "web"), "PYTHONUNBUFFERED": "1"}

    if args.agent:
        # Offer the build for download, as on a real server.
        os.makedirs(os.path.join(data, "downloads"), exist_ok=True)
        shutil.copy(args.agent, os.path.join(data, "downloads", Path(args.agent).name))

    # Throwaway user, created directly in the throwaway database.
    subprocess.run([sys.executable, "-c",
                    "from app.db import init_db, SessionLocal; from app.models import User; from app.security import hash_password;"
                    "init_db(); db=SessionLocal(); db.add(User(email='e2e@test.local', name='E2E Tech', role='admin',"
                    "password_hash=hash_password('e2e-password-123'))); db.commit()"],
                   cwd=ROOT / "server", env=env, check=True)
    server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port)],
                              cwd=ROOT / "server", env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    agent = None
    try:
        api = Api(base)
        for _ in range(60):
            try:
                api("GET", "/api/connector")
                break
            except OSError:
                time.sleep(0.5)
        api.token = api("POST", "/api/auth/login", {"email": "e2e@test.local", "password": "e2e-password-123"})["token"]
        sess = api("POST", "/api/sessions", {"name": "E2E"})
        print(f"server on {base}, session code {sess['code']}", flush=True)

        if args.agent:
            # Download it like a team member would and run it without --server: it must find
            # this server from the address written onto it at download.
            name = Path(args.agent).name
            exe = Path(data) / "fetched" / name
            exe.parent.mkdir()
            with urllib.request.urlopen(f"{base}/api/connector/download/{name}") as r:
                exe.write_bytes(r.read())
            exe.chmod(0o755)
            agent_cmd = [str(exe)]
        else:
            agent_cmd = [sys.executable, "-m", "rt_agent", "--server", base]
        agent_cmd += ["--code", sess["code"], "--console"] + ([] if args.real_screen else ["--demo"])
        agent = subprocess.Popen(agent_cmd, cwd=ROOT / "agent", stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        await asyncio.sleep(4)
        if agent.poll() is not None:
            print(agent.stdout.read(), flush=True)
            raise SystemExit(f"FAIL: the connector exited (code {agent.returncode})")
        agent.stdin.write("y\n")
        agent.stdin.flush()

        results: dict = {}
        await technician_window(base.replace("http", "ws"), sess["id"], api.token, results)
        listing = {s["id"]: s for s in api("GET", "/api/sessions")}[sess["id"]]

        check(results["frames"] >= 1, f"screen frames received ({results['frames']}, size {results.get('size')})", failures)
        check(listing["consent"] and listing["guest_connected"], "customer consent recorded and agent connected", failures)
        check("monitors" in results["types"] and "sysinfo" in results["types"], "monitor list and system info sent", failures)
        check(results.get("fs_entries") is not None, f"file listing works ({results.get('fs_entries')} entries)", failures)
        check("TERM_42" in results["term"], "remote terminal runs commands", failures)
        req = urllib.request.Request(f"{base}/api/sessions/{sess['id']}/thumb", headers={"Authorization": f"Bearer {api.token}"})
        try:
            with urllib.request.urlopen(req) as r:
                thumb = (r.headers.get("Content-Type"), r.read()[:2])
        except urllib.error.HTTPError as e:
            thumb = (f"HTTP {e.code}", b"")
        check(thumb == ("image/jpeg", b"\xff\xd8"), f"screen preview for the console ({thumb[0]})", failures)
        p = results.get("privacy") or {}
        check(p.get("on") is False and bool(p.get("error")), "hiding the screen is refused for a support session", failures)
        check(bool(listing["guest_info"].get("hostname")), f"computer name reported ({listing['guest_info'].get('hostname')})", failures)

        api("POST", f"/api/sessions/{sess['id']}/end", {})
        try:
            agent.wait(15)
        except subprocess.TimeoutExpired:
            agent.kill()
        out = agent.stdout.read()
        check(agent.returncode == 0, f"agent exits cleanly when the session ends (code {agent.returncode})", failures)
        check("hello from tech" in out, "chat message reached the customer", failures)
        await reconnect_checks(base, api, failures)
        if failures:
            print("---- agent output ----\n" + out[-3000:])
    finally:
        if agent and agent.poll() is None:
            agent.kill()
        server.terminate()
        try:
            server.wait(10)
        except subprocess.TimeoutExpired:
            server.kill()

    print(f"\n{'FAILED' if failures else 'ALL PASSED'} on {sys.platform}" + (f": {len(failures)} check(s) failed" if failures else ""))
    return 1 if failures else 0


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--agent", help="Path to a built connector to test instead of the source")
    p.add_argument("--real-screen", action="store_true", help="Capture the real screen instead of the demo screen")
    args = p.parse_args()
    if IS_WINDOWS:
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    return asyncio.run(run(args))


if __name__ == "__main__":
    raise SystemExit(main())
