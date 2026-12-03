#!/usr/bin/env bash
# Puts the connector builds into the server's downloads folder, where the /join page
# offers them.
#
#   sudo bash /opt/rt/deploy/fetch-connectors.sh
#
# GitHub builds the connectors (.github/workflows/build-agent.yml) and publishes them on
# the release "connectors-<branch>" of this repository. This downloads the ones for the
# branch checked out here. install.sh and update.sh run it; run it by hand once a build
# on GitHub has finished. A file already in the downloads folder is kept when its
# download fails.
#
#   TAG=connectors-main bash deploy/fetch-connectors.sh    (another branch's builds)
#
# The repository must be public: its release files then download without signing in.

set -euo pipefail
APP="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE=/etc/rt-server.env
FILES="rt-agent-windows.exe rt-agent-mac.zip rt-agent-linux"

# Downloads folder: the server's own setting, else the default from install.sh.
DEST="${RT_DOWNLOADS_DIR:-}"
if [ -z "$DEST" ] && [ -r "$ENV_FILE" ]; then
  DEST=$(set -a; . "$ENV_FILE"; printf '%s' "${RT_DOWNLOADS_DIR:-}") || DEST=""
fi
DEST="${DEST:-/var/lib/rt-server/downloads}"

# owner/name of the GitHub repository this checkout came from.
url=$(git -C "$APP" remote get-url origin 2>/dev/null || true)
slug=$(printf '%s' "$url" | sed -E 's#^(https?://([^/@]+@)?github\.com/|git@github\.com:|ssh://git@github\.com/)##; s#\.git$##; s#/+$##')
if ! printf '%s' "$slug" | grep -Eq '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$'; then
  echo "Cannot tell which GitHub repository $APP came from (origin: ${url:-none})."
  exit 1
fi

if [ -z "${TAG:-}" ]; then
  branch=$(git -C "$APP" rev-parse --abbrev-ref HEAD)
  if [ "$branch" = "HEAD" ]; then
    echo "No branch is checked out in $APP. Run again with TAG=connectors-<branch>."
    exit 1
  fi
  TAG="connectors-${branch//\//-}"
fi
base="https://github.com/$slug/releases/download/$TAG"

if [ ! -d "$DEST" ] || [ ! -w "$DEST" ]; then
  echo "Cannot write to $DEST. Run with sudo."
  exit 1
fi
as_rt=""
if [ "$(id -u)" -eq 0 ] && id rt >/dev/null 2>&1; then as_rt=1; fi

echo "Connector builds from $base"
got=0
total=0
for f in $FILES; do
  total=$((total + 1))
  # "~" is not a character the server lists, so a half-downloaded file never shows on /join.
  tmp="$DEST/$f.new~"
  if err=$(curl -fsSL --retry 2 -m 600 -o "$tmp" "$base/$f" 2>&1) && [ -s "$tmp" ]; then
    chmod 644 "$tmp"
    [ -z "$as_rt" ] || chown rt:rt "$tmp"
    mv -f "$tmp" "$DEST/$f"
    echo "  $f  $(du -h "$DEST/$f" | cut -f1)"
    got=$((got + 1))
  else
    rm -f "$tmp"
    echo "  $f  not available${err:+ ($err)}"
  fi
done

if [ "$got" -eq 0 ]; then
  echo "No connector builds on the release $TAG yet. They appear there when the"
  echo "\"Build connector\" workflow finishes on GitHub (Actions tab). Then run this again."
  exit 1
fi
echo "$got of $total connector builds are in $DEST."
