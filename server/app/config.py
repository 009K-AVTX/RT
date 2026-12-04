"""Runtime configuration, read from environment variables.

Every setting has a development default so `uvicorn app.main:app` works out
of the box. Set the variables in production (see deploy/rt-server.env.example).
"""

from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("RT_DATA_DIR", BASE_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.environ.get("RT_DATABASE_URL", f"sqlite:///{DATA_DIR / 'rt.db'}")

# Folder holding agent builds offered on the /join page (e.g. rt-agent-windows.exe).
DOWNLOADS_DIR = Path(os.environ.get("RT_DOWNLOADS_DIR", DATA_DIR / "downloads"))
DOWNLOADS_DIR.mkdir(parents=True, exist_ok=True)

# Built web console (web/dist). Served by FastAPI when present; nginx can serve it instead.
WEB_DIST_DIR = Path(os.environ.get("RT_WEB_DIST", BASE_DIR.parent / "web" / "dist"))


def _load_secret() -> str:
    env = os.environ.get("RT_SECRET_KEY")
    if env:
        return env
    path = DATA_DIR / "secret.key"
    if path.exists():
        return path.read_text().strip()
    key = secrets.token_urlsafe(48)
    path.write_text(key)
    path.chmod(0o600)
    return key


SECRET_KEY = _load_secret()
TOKEN_TTL_HOURS = int(os.environ.get("RT_TOKEN_TTL_HOURS", "12"))

# Display name shown to the person at the remote computer in the consent prompt.
ORG_NAME = os.environ.get("RT_ORG_NAME", "Remote Support")

# Comma-separated origins allowed to call the API from a browser (dev server).
CORS_ORIGINS = [o for o in os.environ.get("RT_CORS_ORIGINS", "http://localhost:5173").split(",") if o]

SESSION_CODE_TTL_HOURS = int(os.environ.get("RT_SESSION_CODE_TTL_HOURS", "24"))

# Grace period after a machine's connection drops before the console is told it is offline.
# A brief drop or sleep/wake inside this window reconnects without ever showing offline.
RECONNECT_GRACE_SECONDS = int(os.environ.get("RT_RECONNECT_GRACE_SECONDS", "90"))
