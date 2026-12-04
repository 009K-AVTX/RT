"""Chat test: the real server on a throwaway database, a simulated connector, the
console's REST calls and a session window. No screen capture, so it runs anywhere.

    python tests/chat_test.py

Needs the server's requirements and `websockets` installed in the running Python.
"""
import asyncio
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import socket
import urllib.request
from pathlib import Path

import websockets

ROOT = str(Path(__file__).resolve().parent.parent / "server")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


PORT = free_port()
BASE = f"http://127.0.0.1:{PORT}"
fails = []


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
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


async def recv_type(ws, t, timeout=3):
    end = time.monotonic() + timeout
    while True:
        raw = await asyncio.wait_for(ws.recv(), max(0.05, end - time.monotonic()))
        if isinstance(raw, bytes):
            continue
        m = json.loads(raw)
        if m.get("type") == t:
            return m


async def main(env):
    sys.path.insert(0, ROOT)
    os.environ.update(env)
    from app.db import SessionLocal, init_db
    from app.models import User
    from app.security import hash_password
    init_db()
    db = SessionLocal()
    for e, n in (("a@x.io", "Alice"), ("b@x.io", "Bob")):
        db.add(User(email=e, name=n, password_hash=hash_password("password123"), role="admin"))
    db.commit()
    db.close()

    ta = call("POST", "/auth/login", body={"email": "a@x.io", "password": "password123"})[1]["token"]
    tb = call("POST", "/auth/login", body={"email": "b@x.io", "password": "password123"})[1]["token"]
    st, sess = call("POST", "/sessions", ta, {"name": "Nymeria"})
    sid, code = sess["id"], sess["code"]
    check(sess["chat_unread"] == 0 and sess["chat_last_id"] == 0, "new session has no chat")

    st, _ = call("POST", f"/sessions/{sid}/chat", ta, {"text": "hello?"})
    check(st == 409, "sending before the computer connects is refused (409)")

    async with websockets.connect(f"ws://127.0.0.1:{PORT}/api/ws/agent") as agent:
        await agent.send(json.dumps({"type": "hello", "code": code, "version": "0.2.0",
                                     "info": {"hostname": "DESKTOP-JUVA81R", "user": "jayd"}, "instance": "i1"}))
        await recv_type(agent, "welcome")
        # The person writes before allowing the session: kept anyway.
        await agent.send(json.dumps({"type": "chat", "from": "guest", "text": "Hi, is someone there?"}))
        await asyncio.sleep(0.3)
        rows = {s["id"]: s for s in call("GET", "/sessions", ta)[1]}
        check(rows[sid]["chat_unread"] == 1, "guest message before consent counts as unread")
        st, _ = call("POST", f"/sessions/{sid}/chat", ta, {"text": "early"})
        check(st == 409, "technician cannot write before the person allows the session")

        await agent.send(json.dumps({"type": "consent", "granted": True}))
        await asyncio.sleep(0.2)

        # Bob has the session window open.
        async with websockets.connect(f"ws://127.0.0.1:{PORT}/api/ws/operator/{sid}") as op:
            await op.send(json.dumps({"type": "auth", "token": tb}))
            await recv_type(op, "hello")
            await recv_type(agent, "operator_join")

            await agent.send(json.dumps({"type": "chat", "from": "guest", "text": "The screen is frozen again"}))
            m = await recv_type(op, "chat")
            check(m["from"] == "guest" and m["text"] == "The screen is frozen again" and m["id"] > 0,
                  "guest message reaches the open session window with an id")

            st, line = call("POST", f"/sessions/{sid}/chat", ta, {"text": "  Yes, I can see it. Give me a minute.  "})
            check(st == 200 and line["from"] == "technician" and line["name"] == "Alice"
                  and line["text"] == "Yes, I can see it. Give me a minute.", "console send returns the saved line")
            a = await recv_type(agent, "chat")
            check(a["text"] == "Yes, I can see it. Give me a minute." and a["name"] == "Alice",
                  "console message pops up on the connector")
            m = await recv_type(op, "chat")
            check(m["from"] == "technician" and m["name"] == "Alice", "console message shows in the open session window")

            await op.send(json.dumps({"type": "chat", "text": "From the window"}))
            a = await recv_type(agent, "chat")
            check(a["text"] == "From the window" and a["name"] == "Bob", "session-window message reaches the connector")
            await op.send(json.dumps({"type": "chat", "text": "   "}))
            await asyncio.sleep(0.3)

            hist = call("GET", f"/sessions/{sid}/chat", ta)[1]
            check([h["text"] for h in hist] == ["Hi, is someone there?", "The screen is frozen again",
                                                "Yes, I can see it. Give me a minute.", "From the window"],
                  "history is complete, in order, blank lines dropped")
            check(hist[0]["name"] == "jayd" and hist[3]["user_id"] is not None, "names and user ids are kept")
            after = call("GET", f"/sessions/{sid}/chat?after={hist[1]['id']}", ta)[1]
            check(len(after) == 2, "after= returns only newer lines")

            ra = {s["id"]: s for s in call("GET", "/sessions", ta)[1]}[sid]
            rb = {s["id"]: s for s in call("GET", "/sessions", tb)[1]}[sid]
            check(ra["chat_unread"] == 0, "sending marks everything before it as read for the sender")
            check(rb["chat_unread"] == 2, "another technician still has both guest messages unread")
            check(ra["chat_last_id"] == hist[-1]["id"], "chat_last_id is the newest line")

            call("POST", f"/sessions/{sid}/chat/read", tb, {"last_id": hist[0]["id"]})
            rb = call("GET", f"/sessions/{sid}", tb)[1]
            check(rb["chat_unread"] == 1, "reading up to a line leaves later ones unread")
            call("POST", f"/sessions/{sid}/chat/read", tb, {})
            call("POST", f"/sessions/{sid}/chat/read", tb, {"last_id": 1})  # never goes backwards
            rb = call("GET", f"/sessions/{sid}", tb)[1]
            check(rb["chat_unread"] == 0, "mark all read, and an older id does not undo it")

            st, _ = call("POST", f"/sessions/{sid}/chat", ta, {"text": ""})
            check(st == 422, "empty message is refused")
            st, _ = call("POST", f"/sessions/{sid}/chat", ta, {"text": "x" * 4001})
            check(st == 422, "over-long message is refused")
            st, _ = call("GET", f"/sessions/{sid}/chat")
            check(st in (401, 403), "chat history needs sign-in")

    await asyncio.sleep(0.3)
    st, _ = call("POST", f"/sessions/{sid}/chat", ta, {"text": "anyone?"})
    check(st == 409, "sending after the computer disconnects is refused (409)")


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    env = {"RT_DATA_DIR": tmp, "RT_SECRET_KEY": "test-secret-key-test-secret-key-0123456789", "RT_RECONNECT_GRACE_SECONDS": "0"}
    srv = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(PORT), "--log-level", "warning"],
                           cwd=ROOT, env={**os.environ, **env})
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(BASE + "/api/connector")
                break
            except Exception:
                time.sleep(0.2)
        asyncio.run(main(env))
    finally:
        srv.terminate()
        srv.wait()
    print(f"\n{len(fails)} failed" if fails else "\nALL PASSED")
    sys.exit(1 if fails else 0)
