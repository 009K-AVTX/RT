#!/usr/bin/env bash
# Updates RT on the VPS to the latest code on GitHub and restarts it.
#
#   sudo bash /opt/rt/deploy/update.sh
#
# The database and settings in /var/lib/rt-server are kept. The connector downloads are
# refreshed from GitHub (deploy/fetch-connectors.sh); when GitHub has none, they are kept too.
# Restarting disconnects open sessions for a few seconds; team computers reconnect by themselves.
#
# The new console is built next to the one in use and swapped in together with the server
# restart, so a failed build changes nothing. Used by deploy/auto-update.sh with:
#   RT_TARGET=<commit>  update to that commit instead of the newest one on GitHub
#   RT_WAIT_IDLE=1      before the swap and restart, wait until nobody is in a session

set -euo pipefail
APP=/opt/rt
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }

cd "$APP"
before=$(git rev-parse --short HEAD)
git fetch -q origin
target="${RT_TARGET:-}"
[ -n "$target" ] || target='@{upstream}'
git merge -q --ff-only "$target"
after=$(git rev-parse --short HEAD)
echo "Code: $before -> $after"

"$APP/server/.venv/bin/pip" install -q -r server/requirements.txt
rm -rf web/dist.new
(cd web && npm ci --no-audit --no-fund && npm run build -- --outDir dist.new --emptyOutDir)

bash deploy/fetch-connectors.sh || echo "Keeping the connector downloads already on this server."

install -m 644 deploy/rt-server.service /etc/systemd/system/rt-server.service
install -m 644 deploy/rt-auto-update.service deploy/rt-auto-update.timer /etc/systemd/system/
systemctl daemon-reload

if [ "${RT_WAIT_IDLE:-0}" = "1" ]; then
  while reason=$(bash deploy/rt-busy.sh); do
    echo "$reason Waiting to restart."
    sleep 30
  done
fi

# Swap in the new console and restart the server together.
rm -rf web/dist.old
[ -d web/dist ] && mv web/dist web/dist.old
mv web/dist.new web/dist
rm -rf web/dist.old
systemctl restart rt-server
sleep 2
systemctl is-active --quiet rt-server && echo "RT server: running" || { journalctl -u rt-server -n 30 --no-pager; exit 1; }
nginx -t && systemctl reload nginx
echo "Updated to $after."
