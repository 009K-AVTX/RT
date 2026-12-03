#!/usr/bin/env bash
# Updates RT on the VPS to the latest code on GitHub and restarts it.
#
#   sudo bash /opt/rt/deploy/update.sh
#
# The database and settings in /var/lib/rt-server are kept. The connector downloads are
# refreshed from GitHub (deploy/fetch-connectors.sh); when GitHub has none, they are kept too.
# Restarting disconnects open sessions for a few seconds; team computers reconnect by themselves.

set -euo pipefail
APP=/opt/rt
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }

cd "$APP"
before=$(git rev-parse --short HEAD)
git pull --ff-only
after=$(git rev-parse --short HEAD)
echo "Code: $before -> $after"

"$APP/server/.venv/bin/pip" install -q -r server/requirements.txt
(cd web && npm ci --no-audit --no-fund && npm run build)

bash deploy/fetch-connectors.sh || echo "Keeping the connector downloads already on this server."

install -m 644 deploy/rt-server.service /etc/systemd/system/rt-server.service
systemctl daemon-reload
systemctl restart rt-server
sleep 2
systemctl is-active --quiet rt-server && echo "RT server: running" || { journalctl -u rt-server -n 30 --no-pager; exit 1; }
nginx -t && systemctl reload nginx
echo "Updated to $after."
