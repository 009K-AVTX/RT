"""Tests the reconnect grace window and the offline audit line.

Runs the real server with a 2-second grace window on a throwaway database.
Checks: a drop does NOT immediately show offline; a reconnect inside the window
shows no offline; a drop with no reconnect marks offline after the window AND
writes an 'agent_offline' audit line; the row is never removed on a drop.
"""
import asyncio
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import websockets

ROOT = str(Path(__file__).resolve().parent.parent / "server")
GRACE = 2
fails = []


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]


PORT = free_port()
BASE = f"http://127.0.0.1:{PORT}"


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def call(method, path, token=None, body=None):
    req = urllib.request.Request(BASE + "/api" + path, method=method,
                                 data=None if body is None else json.dumps(body).encode())
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:  # noqa
        return e.code, json.loads(e.read() or b"{}")


import urllib.error  # noqa: E402


async def connect_agent(code):
    ws = await websockets.connect(f"ws://127.0.0.1:{PORT}/api/ws/agent")
    await ws.send(json.dumps({"type": "hello", "code": code, "version": "0.3.0",
                              "info": {"hostname": "DESKTOP-GRACE", "user": "t"}, "instance": "same-run"}))
    # read welcome
    while True:
        m = json.loads(await asyncio.wait_for(ws.recv(), 3))
        if m.get("type") == "welcome":
            break
    await ws.send(json.dumps({"type": "consent", "granted": True}))
    await asyncio.sleep(0.2)
    return ws


def connected(token, sid):
    rows = {s["id"]: s for s in call("GET", "/sessions", token)[1]}
    return rows[sid]["guest_connected"]


async def main(env):
    sys.path.insert(0, ROOT); os.environ.update(env)
    from app.db import SessionLocal, init_db
    from app.models import User, AuditLog, SupportSession
    from app.security import hash_password
    init_db()
    db = SessionLocal()
    db.add(User(email="a@x.io", name="Alice", password_hash=hash_password("password123"), role="admin"))
    db.commit(); db.close()
    token = call("POST", "/auth/login", body={"email": "a@x.io", "password": "password123"})[1]["token"]
    sid = call("POST", "/sessions", token, {"name": "GraceBox"})[1]["id"]
    code = call("GET", f"/sessions/{sid}", token)[1]["code"]

    ws = await connect_agent(code)
    check(connected(token, sid), "machine shows connected after it connects")

    # --- drop, then check it does NOT immediately go offline (grace window) ---
    await ws.close()
    await asyncio.sleep(0.5)  # well under the 2s grace
    check(connected(token, sid), "within grace: still shows connected after a drop")

    # --- reconnect inside the window: no offline shown, row intact ---
    ws = await connect_agent(code)
    await asyncio.sleep(0.3)
    check(connected(token, sid), "reconnect inside grace: stays connected (no offline flicker)")

    # --- drop and DO NOT reconnect: after grace it goes offline ---
    await ws.close()
    await asyncio.sleep(0.6)
    check(connected(token, sid), "still connected just after drop (grace not elapsed)")
    await asyncio.sleep(GRACE + 1.0)
    check(not connected(token, sid), "after grace with no reconnect: now shows offline")

    # --- the row is NOT removed, and an audit line recorded the offline ---
    db = SessionLocal()
    row = db.get(SupportSession, sid)
    check(row is not None and row.ended_at is None, "row kept (not removed, not ended) on a drop")
    offline = db.query(AuditLog).filter(AuditLog.session_id == sid, AuditLog.action == "agent_offline").all()
    check(len(offline) >= 1, "an 'agent_offline' audit line was written")
    check(any("no reconnect" in (a.detail or "") for a in offline), "offline line records the reason/trigger")
    db.close()


if __name__ == "__main__":
    import tempfile
    tmp = tempfile.mkdtemp()
    env = {"RT_DATA_DIR": tmp, "RT_SECRET_KEY": "k" * 40, "RT_RECONNECT_GRACE_SECONDS": str(GRACE)}
    srv = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(PORT), "--log-level", "warning"],
                           cwd=ROOT, env={**os.environ, **env})
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(BASE + "/api/connector"); break
            except Exception:
                time.sleep(0.2)
        asyncio.run(main(env))
    finally:
        srv.terminate(); srv.wait()
    print(f"\n{len(fails)} failed" if fails else "\nALL PASSED")
    sys.exit(1 if fails else 0)
