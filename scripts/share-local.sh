#!/usr/bin/env bash
# Share the backend running on this PC through the Netlify-hosted console, for testing.
#
#   scripts/share-local.sh          (Ctrl+C to stop)
#
# What it does, and keeps doing until you press Ctrl+C:
#   1. Runs the RT server on port 8010 (or uses the one already running there).
#   2. Builds the console and publishes it to Netlify.
#   3. Opens a Cloudflare quick tunnel to the server and writes its address to
#      rt-config.json on the Netlify site. The console and the connectors read that
#      file, so a new tunnel address needs no rebuild and no reinstall.
#   4. Every 15 s: if the tunnel or the server stopped, starts it again and, when the
#      tunnel address changed, publishes the new one (only that small file uploads).
#
# Settings: scripts/share-local.env (not committed), e.g.
#   NETLIFY_SITE_ID=your-site-id          (Netlify: Site configuration -> Site ID)
#   SITE_URL=https://your-site.netlify.app
# Needs: cloudflared, and netlify-cli signed in (npx netlify-cli login).
#
# Not for production: the VPS setup (deploy/install.sh) serves console and server
# on one domain and needs none of this.

set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$ROOT/scripts/share-local.env" ] && . "$ROOT/scripts/share-local.env"
NETLIFY_SITE_ID="${NETLIFY_SITE_ID:?Set NETLIFY_SITE_ID in scripts/share-local.env}"
SITE_URL="${SITE_URL:?Set SITE_URL in scripts/share-local.env}"
SITE_URL="${SITE_URL%/}"
PORT=8010
LOGS="$ROOT/server/data/share-local"
mkdir -p "$LOGS"

say() { printf '\033[1m[%s] %s\033[0m\n' "$(date +%H:%M:%S)" "$*"; }
started_server="" tunnel_pid="" host=""

cleanup() {
  say "Stopping"
  [ -n "$tunnel_pid" ] && kill "$tunnel_pid" 2>/dev/null
  [ -n "$started_server" ] && kill "$started_server" 2>/dev/null
  say "Tunnel closed. The Netlify console shows 'Server unreachable' until you run this again."
  exit 0
}
trap cleanup INT TERM

server_up() { curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$PORT/api/connector"; }
allows_site() {
  [ "$(curl -s -m 5 -o /dev/null -w '%{http_code}' -X OPTIONS "http://127.0.0.1:$PORT/api/auth/login" \
        -H "Origin: $SITE_URL" -H 'Access-Control-Request-Method: POST')" = "200" ]
}

start_server() {
  say "Starting the RT server on port $PORT"
  (cd "$ROOT/server" && RT_CORS_ORIGINS="$SITE_URL,http://localhost:5173" exec .venv/bin/uvicorn app.main:app \
      --port $PORT --ws-ping-interval 10 --ws-ping-timeout 10 >>"$LOGS/server.log" 2>&1) &
  started_server=$!
  for _ in $(seq 1 30); do server_up && return 0; sleep 1; done
  say "The server did not start; see $LOGS/server.log"; return 1
}

start_tunnel() {
  [ -n "$tunnel_pid" ] && kill "$tunnel_pid" 2>/dev/null
  : >"$LOGS/tunnel.log"
  cloudflared tunnel --no-autoupdate --url "http://localhost:$PORT" >>"$LOGS/tunnel.log" 2>&1 &
  tunnel_pid=$!
  for _ in $(seq 1 40); do
    new=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOGS/tunnel.log" | head -1)
    [ -n "$new" ] && { host="$new"; return 0; }
    sleep 1
  done
  say "No tunnel address yet; see $LOGS/tunnel.log"; return 1
}

publish() {
  printf '{"api": "%s"}\n' "$host" >"$ROOT/web/dist/rt-config.json"
  say "Publishing to $SITE_URL (backend: $host)"
  (cd "$ROOT/web" && npx --yes netlify-cli deploy --dir=dist --prod --no-build \
      --site "$NETLIFY_SITE_ID" --message "rt-config: $host" >"$LOGS/netlify.log" 2>&1) \
    || { say "Netlify deploy failed; see $LOGS/netlify.log"; return 1; }
  for _ in $(seq 1 10); do
    [ "$(curl -fsS -m 5 "$SITE_URL/rt-config.json?t=$RANDOM" 2>/dev/null)" = "{\"api\": \"$host\"}" ] && { say "Live: $SITE_URL"; return 0; }
    sleep 2
  done
  say "Published, but $SITE_URL/rt-config.json does not show the new address yet"
}

tunnel_ok() {
  kill -0 "$tunnel_pid" 2>/dev/null && curl -fsS -m 10 -o /dev/null "$host/api/connector"
}

# ---- start ------------------------------------------------------------------------
command -v cloudflared >/dev/null || { echo "cloudflared is not installed."; exit 1; }
if server_up; then
  allows_site || { echo "A server already runs on port $PORT but does not allow $SITE_URL. Stop it, or restart it with RT_CORS_ORIGINS=$SITE_URL"; exit 1; }
  say "Using the RT server already running on port $PORT"
else
  start_server || exit 1
fi

say "Building the console"
(cd "$ROOT/web" && env -u VITE_API_URL npm run build >"$LOGS/build.log" 2>&1) || { say "Build failed; see $LOGS/build.log"; exit 1; }

say "Opening the tunnel"
start_tunnel || exit 1
for _ in $(seq 1 20); do curl -fsS -m 5 -o /dev/null "$host/api/connector" && break; sleep 2; done
publish

say "Running. Leave this open; Ctrl+C to stop."
while true; do
  sleep 15
  if [ -n "$started_server" ] && ! server_up; then
    say "The server stopped; starting it again"; start_server
  fi
  if ! tunnel_ok && ! { sleep 5; tunnel_ok; }; then
    say "The tunnel is down; opening a new one"
    old="$host"
    start_tunnel && for _ in $(seq 1 20); do curl -fsS -m 5 -o /dev/null "$host/api/connector" && break; sleep 2; done
    [ "$host" != "$old" ] && publish
  fi
done
