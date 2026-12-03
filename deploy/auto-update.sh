#!/usr/bin/env bash
# Keeps RT on this server up to date with its branch on GitHub without interrupting anyone.
# rt-auto-update.timer runs it every 5 minutes.
#
#   Turn on:   sudo systemctl enable --now rt-auto-update.timer
#   Turn off:  sudo systemctl disable --now rt-auto-update.timer
#   Run now:   sudo systemctl start rt-auto-update
#   Log:       journalctl -u rt-auto-update -n 50 --no-pager
#
# It updates only when all of these hold:
#   1. the branch checked out here has new commits on GitHub;
#   2. GitHub's "Build connector" run (connector build + end-to-end tests) passed for them,
#      when they change the connector, the server or the tests;
#   3. nobody is in a session (deploy/rt-busy.sh). update.sh waits for that again right
#      before it switches the console and restarts the server.
# If the update fails, the code goes back to the previous commit (the console and server in
# use were never changed) and that commit is not tried again; the next push is.

set -euo pipefail
APP=/opt/rt
STATE=/var/lib/rt-server/auto-update
[ "$(id -u)" -eq 0 ] || { echo "Run as root."; exit 1; }

exec 9>/run/rt-auto-update.lock
flock -n 9 || { echo "An update is already running."; exit 0; }

cd "$APP"
mkdir -p "$STATE"
branch=$(git rev-parse --abbrev-ref HEAD)
[ "$branch" != "HEAD" ] || { echo "No branch is checked out in $APP."; exit 1; }

git fetch -q origin "$branch"
current=$(git rev-parse HEAD)
target=$(git rev-parse "origin/$branch")
[ "$current" != "$target" ] || exit 0
if ! git merge-base --is-ancestor "$current" "$target"; then
  echo "This server has commits that are not on GitHub ($branch). Update it by hand."
  exit 1
fi
if [ "$(cat "$STATE/failed" 2>/dev/null)" = "$target" ]; then
  exit 0  # already failed once; waiting for a new commit
fi
short=${target:0:7}

# 2. Tests. The newest new commit that touches what GitHub builds and tests must have passed.
tested=$(git log -1 --format=%H "$current..$target" -- agent server tests .github/workflows/build-agent.yml)
if [ -n "$tested" ]; then
  url=$(git remote get-url origin)
  slug=$(printf '%s' "$url" | sed -E 's#^(https?://([^/@]+@)?github\.com/|git@github\.com:|ssh://git@github\.com/)##; s#\.git$##; s#/+$##')
  runs=$(curl -fsS -m 20 -H "Accept: application/vnd.github+json" \
           "https://api.github.com/repos/$slug/actions/runs?head_sha=$tested&event=push&per_page=50") \
    || { echo "Cannot ask GitHub about the build of ${tested:0:7}; trying again later."; exit 0; }
  result=$(python3 -c '
import json, sys
runs = [r for r in json.loads(sys.argv[1]).get("workflow_runs", [])
        if r.get("name") == "Build connector" and r.get("head_branch") == sys.argv[2]]
if not runs:
    print("pending")
else:
    r = max(runs, key=lambda r: (r.get("run_attempt", 1), r.get("created_at", "")))
    print("pending" if r.get("status") != "completed" else ("passed" if r.get("conclusion") == "success" else "failed"))
' "$runs" "$branch")
  case "$result" in
    pending) echo "Waiting for GitHub's build and tests of ${tested:0:7}."; exit 0 ;;
    failed)  echo "GitHub's build or tests failed for ${tested:0:7}: not deploying $short."
             echo "$target" > "$STATE/failed"; exit 0 ;;
  esac
fi

# 3. Nobody in a session.
if reason=$(bash "$APP/deploy/rt-busy.sh"); then
  echo "$reason Trying again in 5 minutes."
  exit 0
fi

echo "Updating ${current:0:7} -> $short"
if RT_TARGET="$target" RT_WAIT_IDLE=1 bash "$APP/deploy/update.sh"; then
  rm -f "$STATE/failed"
  echo "$(date -Is) ${current:0:7} -> $short" >> "$STATE/history"
else
  echo "Update to $short failed: going back to ${current:0:7}."
  git reset -q --hard "$current"
  "$APP/server/.venv/bin/pip" install -q -r server/requirements.txt || true
  rm -rf "$APP/web/dist.new"
  echo "$target" > "$STATE/failed"
  exit 1
fi
