#!/usr/bin/env bash
# Sets up RT (console + server) on one fresh Ubuntu 22.04 / 24.04 VPS.
#
#   sudo DOMAIN=rt.example.com EMAIL=you@example.com bash deploy/install.sh
#
# Run it from the repository checked out at /opt/rt. Safe to run again: it keeps
# the existing database, secret key and settings, and only refreshes the rest.
#
# Before running: point the domain's DNS A record at this server's IP, so the
# HTTPS certificate can be issued. Set NO_TLS=1 to skip HTTPS (testing only).
#
# Data lives in PostgreSQL (database "rt", user "rt", password generated into
# /etc/rt-server.env), backed up daily to /var/lib/rt-server/backups (14 days kept).

set -euo pipefail

DOMAIN="${DOMAIN:?Set DOMAIN, e.g. DOMAIN=rt.example.com}"
EMAIL="${EMAIL:-}"
ORG_NAME="${ORG_NAME:-Remote Support}"
APP=/opt/rt
DATA=/var/lib/rt-server
ENV_FILE=/etc/rt-server.env

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
[ -f "$APP/server/app/main.py" ] || { echo "Check out the repository at $APP first (see README)."; exit 1; }

say "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q python3 python3-venv python3-pip nginx certbot python3-certbot-nginx git curl ca-certificates postgresql

# The console's build tools need Node.js 20.19+ (Ubuntu's own package is older).
node_ok() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)'; }
if ! node_ok; then
  say "Installing Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
fi

say "Creating the rt service user and data folder"
id rt >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin rt
mkdir -p "$DATA/downloads"
chown -R rt:rt "$DATA"
chmod 750 "$DATA"

say "Installing the server"
python3 -m venv "$APP/server/.venv"
"$APP/server/.venv/bin/pip" install -q --upgrade pip
"$APP/server/.venv/bin/pip" install -q -r "$APP/server/requirements.txt"

say "Building the console"
(cd "$APP/web" && npm ci --no-audit --no-fund && npm run build)

say "Setting up PostgreSQL"
systemctl enable -q --now postgresql
pg() { (cd / && sudo -u postgres psql -v ON_ERROR_STOP=1 -qtA "$@"); }

if [ ! -f "$ENV_FILE" ]; then
  say "Creating the rt database and writing $ENV_FILE"
  SECRET=$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')
  DB_PASS=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')
  if [ "$(pg -c "SELECT 1 FROM pg_roles WHERE rolname = 'rt'")" = "1" ]; then
    pg -c "ALTER ROLE rt WITH LOGIN PASSWORD '$DB_PASS'"
  else
    pg -c "CREATE ROLE rt WITH LOGIN PASSWORD '$DB_PASS'"
  fi
  [ "$(pg -c "SELECT 1 FROM pg_database WHERE datname = 'rt'")" = "1" ] || pg -c "CREATE DATABASE rt OWNER rt"
  sed -e "s|^RT_SECRET_KEY=.*|RT_SECRET_KEY=\"$SECRET\"|" \
      -e "s|^RT_ORG_NAME=.*|RT_ORG_NAME=\"$ORG_NAME\"|" \
      -e "s|^RT_DATABASE_URL=.*|RT_DATABASE_URL=\"postgresql+psycopg://rt:$DB_PASS@localhost/rt\"|" \
      "$APP/deploy/rt-server.env.example" > "$ENV_FILE"
  chown root:rt "$ENV_FILE"
  chmod 640 "$ENV_FILE"
else
  echo "Keeping the existing $ENV_FILE"
fi

say "Scheduling a daily database backup"
mkdir -p "$DATA/backups" && chown root:root "$DATA/backups" && chmod 700 "$DATA/backups"
cat > /etc/cron.daily/rt-backup <<'CRON'
#!/bin/sh
# Daily RT database backup; keeps 14 days. Restore: gunzip -c FILE | sudo -u postgres psql rt
set -e
cd /
f=/var/lib/rt-server/backups/rt-$(date +%F).sql.gz
sudo -u postgres pg_dump rt | gzip > "$f.tmp" && mv "$f.tmp" "$f" && chmod 600 "$f"
find /var/lib/rt-server/backups -name 'rt-*.sql.gz' -mtime +14 -delete
CRON
chmod 755 /etc/cron.daily/rt-backup

say "Starting the RT server"
install -m 644 "$APP/deploy/rt-server.service" /etc/systemd/system/rt-server.service
systemctl daemon-reload
systemctl enable -q rt-server
systemctl restart rt-server

say "Turning on automatic updates (new commits on GitHub, installed when nobody is in a session)"
install -m 644 "$APP/deploy/rt-auto-update.service" "$APP/deploy/rt-auto-update.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q --now rt-auto-update.timer

say "Configuring nginx for $DOMAIN"
SITE=/etc/nginx/sites-available/rt
if [ -f "$SITE" ] && grep -q "managed by Certbot" "$SITE"; then
  echo "Keeping the existing nginx site (it already has HTTPS from certbot)"
else
  sed "s|__DOMAIN__|$DOMAIN|g" "$APP/deploy/nginx.conf" > "$SITE"
fi
ln -sf "$SITE" /etc/nginx/sites-enabled/rt
nginx -t
systemctl reload nginx

if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  say "Opening ports 80 and 443 in the firewall"
  ufw allow 'Nginx Full' >/dev/null
fi

if [ "${NO_TLS:-0}" != "1" ] && ! grep -q "managed by Certbot" "$SITE"; then
  say "Getting the HTTPS certificate"
  if [ -n "$EMAIL" ]; then contact=(-m "$EMAIL"); else contact=(--register-unsafely-without-email); fi
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect --hsts "${contact[@]}"
fi

say "Fetching the connector builds"
bash "$APP/deploy/fetch-connectors.sh" || echo "Continuing without them."

say "Checking"
sleep 2
systemctl is-active --quiet rt-server && echo "RT server: running" || { echo "RT server failed to start:"; journalctl -u rt-server -n 30 --no-pager; exit 1; }
curl -fsS -o /dev/null "http://127.0.0.1:8010/api/connector" && echo "API: answering"

cat <<EOF

Done. Next:
  1. Create the first admin (asks for a password):
       sudo -u rt bash -c 'set -a; . $ENV_FILE; cd $APP/server && .venv/bin/python -m app.cli create-user --email you@example.com --name "Admin" --admin'
  2. Connectors: GitHub builds them on every push (Actions -> Build connector) and this script
     fetched the ones it found into $DATA/downloads/. To fetch again after a build finishes:
       sudo bash $APP/deploy/fetch-connectors.sh
  3. Open https://$DOMAIN
EOF
