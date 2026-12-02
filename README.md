# RT Remote Support

A remote support and RMM tool: technicians sign in to a web console, customers join with a
6-character code (attended), or managed computers stay enrolled (unattended).
**Every session opens in its own browser window**, so a technician can work on several
computers side by side.

| Part | Stack | Folder |
|---|---|---|
| Web console | React 19 + TypeScript, Vite, Tailwind CSS, xterm.js | `web/` |
| Server | Python 3.11+, FastAPI, SQLAlchemy (SQLite in dev, PostgreSQL in production) | `server/` |
| Agent ("connector") | Python, mss (capture), Pillow + numpy (JPEG tiles), pynput (input), tkinter (prompts) | `agent/` |
| Proxy | nginx (TLS, WebSocket upgrade) | `deploy/` |

## How it works

```
 Technician browser                     Server (FastAPI)                      Remote computer
 ┌─────────────────────┐   HTTPS/WSS   ┌──────────────────────┐    WSS     ┌───────────────────┐
 │ Console (list)      │──── REST ────▶│ auth, sessions,      │            │ Agent             │
 │ Session window #1 ──┼── WebSocket ─▶│ devices, audit log   │◀── WSS ────│  consent prompt   │
 │ Session window #2 ──┼── WebSocket ─▶│ hub: relays frames   │            │  red banner + End │
 └─────────────────────┘               │ and input per session│            │  capture/encode   │
                                       └──────────────────────┘            └───────────────────┘
```

- The agent only makes outgoing connections, so it works behind NAT and firewalls.
- The screen is sent as JPEG: a full frame first, then only the 64×64 tiles that changed.
  The server relays frames without decoding them; slow windows skip frames and get a fresh
  full frame when they catch up, so one bad connection never slows down another.
- Each technician window is its own WebSocket. Opening the same session again focuses the
  existing window (fixed window name `rt-session-<id>`). Windows report to the console over
  `BroadcastChannel`, which shows which sessions are open.

### Safety built in

- **Attended:** nothing is shared until the person at the computer clicks *Allow*.
- **While anyone is connected**, a banner stays on top of the remote screen showing who is
  connected, with *Chat* and *End session* buttons. There is deliberately no "blank the
  customer's screen" feature.
- **Unattended** access needs a one-time install token run on the computer itself.
  Removing the device in the console disables the agent remotely.
- Every sign-in, connection, consent decision, terminal, file transfer and session end is
  written to the audit log, shown per session in the console.
- Passwords use bcrypt, sign-in is rate-limited, device tokens are stored hashed.

## Run it locally (development)

```bash
# 1. Server  (port 8010; the console's dev proxy points there)
cd server
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m app.cli create-user --email you@example.com --name "Your Name" --admin
.venv/bin/uvicorn app.main:app --reload --port 8010 --ws-ping-interval 10 --ws-ping-timeout 10

# 2. Console  (http://localhost:5173)
cd web
npm install
npm run dev

# 3. Agent: create a session in the console, then on the computer to support:
cd agent
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m rt_agent --server http://localhost:8010 --code ABC123
#   --demo     share a synthetic test screen instead of the real one
#   --console  text prompts instead of windows (headless machines)
```

## Production

1. Server on Ubuntu with nginx: copy the repo to `/opt/rt`, create the venv, build the
   console (`cd web && npm ci && npm run build`).
2. `deploy/rt-server.env.example` → `/etc/rt-server.env` (set `RT_SECRET_KEY`, the database URL and `RT_ORG_NAME`).
   For PostgreSQL also `pip install "psycopg[binary]"`.
3. `deploy/rt-server.service` → `/etc/systemd/system/`, then `systemctl enable --now rt-server`.
4. `deploy/nginx.conf` → nginx, replace `support.example.com`, run `certbot --nginx`.
5. Create the first admin: `sudo -u rt /opt/rt/server/.venv/bin/python -m app.cli create-user --email … --name … --admin`.
6. Build the connectors and copy them to `RT_DOWNLOADS_DIR`; they then show on `/join`
   (see "Building the connector" below).

Run the server with **one worker**: live sessions are held in memory. The `--ws-ping-*` options make a computer that loses its network show as offline (and its window close) within about 20 seconds. The server trusts the
`X-Real-IP` header for audit and rate limits, so only expose it through nginx (it binds to 127.0.0.1).

## Building the connector

PyInstaller only builds for the OS it runs on. Two ways:

- **GitHub Actions (no Windows/Mac machine needed):** push the repo to GitHub, open
  *Actions → Build connector → Run workflow*, enter your server URL. It runs the end-to-end
  test on Windows, macOS and Linux, builds and tests each connector, and publishes
  `rt-agent-windows.exe`, `rt-agent-mac.zip` and `rt-agent-linux` as downloadable artifacts.
- **By hand** on each OS:
  ```bash
  cd agent
  python -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-build.txt
  .venv/bin/python build.py --server https://support.example.com
  ```

What the connector handles per OS:

| | Windows | macOS |
|---|---|---|
| Package | single `.exe`, no console window | `Remote Support.app`, zipped |
| Display scaling | DPI aware, so clicks land correctly at 125%/150% | Retina handled (capture in pixels, input in points) |
| Permissions | none needed | asks for **Screen Recording** and **Accessibility**, opens System Settings, and warns the technician until granted |
| Terminal | PowerShell | the user's shell (zsh) |
| Unsigned warning | SmartScreen → *More info → Run anyway* | Gatekeeper → right-click → *Open* |

Before giving it to real customers, sign the Windows `.exe` with a code-signing certificate,
and sign and notarize the Mac app with an Apple Developer ID; then those warnings go away.

Test any build with `python tests/e2e.py --agent path/to/connector` (needs the server and agent
packages installed in that Python).

## Using it

- **Support sessions → New session**: gives a code and a link (`/join?code=…`). The customer
  downloads the connector, enters the code and clicks *Allow*. Then click **Connect**, which opens a new window.
- **Computers → Add computer**: gives an install command with a one-time token, run on that computer.
- **In a session window**: monitor switch, quality presets, fit/100%, special keys (Win, Alt+Tab,
  Win+R, lock), clipboard send/get/type, screenshot, full screen (with keyboard lock in Chrome/Edge),
  view-only mode, and side panels for chat, files (browse, download, upload, drag and drop),
  terminal (PowerShell on Windows, shell on macOS/Linux) and system info with live CPU/RAM.

## Known limits (next steps)

| Limit | Plan |
|---|---|
| Agent runs as the signed-in user, so it can't see UAC prompts or the login screen, and Ctrl+Alt+Del opens Task Manager instead | Windows service (SYSTEM) that launches a helper into the user's session, using `SendSAS` for Ctrl+Alt+Del |
| JPEG tiles use more bandwidth than video on fast-moving content | Optional WebRTC + H.264 path (aiortc on the agent), keeping JPEG tiles as the fallback |
| No two-factor sign-in yet | TOTP for technicians |
| Windows terminal has no PTY (line-by-line input; full-screen programs won't work) | ConPTY via `pywinpty` |
| macOS needs Screen Recording + Accessibility permissions granted by the user | Signed, notarized `.app` with a guided permission screen |

See `docs/PROTOCOL.md` for the message formats.
