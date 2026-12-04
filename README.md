# RT Remote Support

A remote support and RMM tool: technicians sign in to a web console, customers join with a
6-character code (attended), or managed computers stay enrolled (unattended).
**Every session opens in its own browser window**, so a technician can work on several
computers side by side.

| Part | Stack | Folder |
|---|---|---|
| Web console | React 19 + TypeScript, Vite, Tailwind CSS, xterm.js | `web/` |
| Server | Python 3.10+, FastAPI, SQLAlchemy (SQLite in dev, PostgreSQL in production) | `server/` |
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
  connected, with a *Chat* button. By default the person at the computer has no *End session*
  button (people kept ending sessions by accident); a technician ends the session from the
  console, and the banner still makes clear when someone is connected. Flip `GUEST_CAN_END`
  in `agent/rt_agent/ui.py` to give the person an *End session* button back.
- **Hide screen** (Windows 10 version 2004 or later): the technician can put a black cover
  over the computer's screen while they work. On a support session (a code) the person at
  the computer is asked first; on an always-connected computer it starts straight away. The
  cover says remote support is in progress, the banner stays above it, it goes away when
  the last technician leaves, and on/off is in the audit log.
- **Screens in the console:** once a session is allowed, the connector sends a small picture
  of the screen (480 px wide) every 3 seconds; every session in the list shows it. The
  selected session's card shows the screen live, with mouse and keyboard, so the team can
  work without a separate window. Clicking a small screen or *Open in window* opens the
  full session window. On support sessions the banner says the technician sees a preview.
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

## Production (one VPS)

Console, server and PostgreSQL all run on one Ubuntu 22.04 / 24.04 VPS behind nginx, on one
domain. `deploy/install.sh` does the whole setup.

1. Point the domain (e.g. `rt.example.com`) at the VPS with a DNS **A record**.
2. On the VPS:
   ```bash
   sudo git clone https://github.com/MicroAv01/RT.git /opt/rt
   sudo DOMAIN=rt.example.com EMAIL=you@example.com ORG_NAME="Your Company" bash /opt/rt/deploy/install.sh
   ```
   It installs Python, Node.js 22, nginx, certbot and PostgreSQL; creates the `rt` user, the
   `rt` database and `/etc/rt-server.env` (generated secret key and database password);
   builds the console; starts the `rt-server` service; configures nginx and gets the HTTPS
   certificate; and schedules a daily database backup (`/var/lib/rt-server/backups`, 14 days).
3. Create the first admin (the script prints this command; it asks for the password):
   ```bash
   sudo -u rt bash -c 'set -a; . /etc/rt-server.env; cd /opt/rt/server && .venv/bin/python -m app.cli create-user --email you@example.com --name "Admin" --admin'
   ```
4. Build the connectors with `https://rt.example.com` (see "Building the connector" below)
   and copy them into `/var/lib/rt-server/downloads/`; they then show on `/join`.

**Automatic updates.** Every 5 minutes the server checks its branch on GitHub
(`deploy/auto-update.sh`, run by `rt-auto-update.timer`). It installs new commits only when
GitHub's connector build and tests passed for them (if they touch the connector, server or
tests) and **nobody is in a session**: no technician window open and no support-session
computer connected. It checks again just before restarting. A failed update is undone and that
commit is skipped until the next push.

- Turn on: `sudo systemctl enable --now rt-auto-update.timer` (install.sh does this)
- Turn off: `sudo systemctl disable --now rt-auto-update.timer`
- Run now: `sudo systemctl start rt-auto-update` · Log: `journalctl -u rt-auto-update -n 50`
- History: `/var/lib/rt-server/auto-update/history`

To keep untested or unreviewed code off the server, protect `main` on GitHub (Settings →
Branches): require a pull request with one approval and the "Build connector" check.

**Updating by hand:** `sudo bash /opt/rt/deploy/update.sh` (does not wait for sessions to end).
Open sessions drop for a few seconds; team computers reconnect by themselves.

**Logs:** `journalctl -u rt-server -f`. **Restore a backup:**
`gunzip -c /var/lib/rt-server/backups/rt-DATE.sql.gz | sudo -u postgres psql rt`.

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

After signing in you land on **Support**: *Create* and *My Sessions* on the left, the list of
sessions in the middle, and the selected session on the right.

- **Create → Support session**: gives a code and a link (`/join?code=…`). The guest downloads
  the connector, enters the code and clicks *Allow*. Then click **Join**, which opens a new window.
- **Create → Always-connected computer**: gives an install command with a one-time token, run on
  that computer. It then shows in the same list and can be joined without a code.
- **In the list**: *Join*, *Edit* (rename) and *Delete* (ends a session, or removes a computer)
  act on the ticked rows, or on the selected one. Press `/` to search.
- **Beside the selected session**: Start (status, invite by code or link, Join), Computer,
  Timeline, Chat, Terminal, Files, Notes, Connector downloads, Session details and Connection.
  Terminal and Files open the session window on that panel. Chat opens a chat box in the corner of the
  Support page; each row has a chat button with a count of unread messages from the person at the
  computer. The server keeps the conversation, so it survives reloads and shows in the session window too.
- **Account button** (bottom left): session history, team, theme and sign out. The **bell**
  shows recent activity and guests who are waiting.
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
