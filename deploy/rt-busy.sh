#!/usr/bin/env bash
# Exits 0 (and says why) when someone is in a session on this server: a technician has a
# session window open, or a support-session computer is connected. Exits 1 when idle,
# and also when the RT server does not answer (nothing to interrupt then).
#
#   bash /opt/rt/deploy/rt-busy.sh && echo "in use"

answer=$(curl -fsS -m 5 http://127.0.0.1:8010/api/internal/activity 2>/dev/null) || exit 1
python3 -c '
import json, sys
a = json.loads(sys.argv[1])
if not a.get("busy"):
    sys.exit(1)
print("In use: %d technician window(s), %d support-session computer(s) connected."
      % (a.get("technicians", 0), a.get("support_sessions", 0)))
' "$answer"
