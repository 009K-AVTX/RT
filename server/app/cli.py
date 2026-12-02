"""Admin command line.

    python -m app.cli create-user --email you@example.com --name "Your Name" --admin
    python -m app.cli reset-password --email you@example.com

Passwords are asked for interactively so they never land in shell history.
"""

from __future__ import annotations

import argparse
import getpass
import sys

from .db import SessionLocal, init_db
from .models import User
from .security import hash_password


def _ask_password() -> str:
    while True:
        pw = getpass.getpass("Password (min 10 characters): ")
        if len(pw) < 10:
            print("Too short.")
            continue
        if getpass.getpass("Repeat password: ") != pw:
            print("Passwords do not match.")
            continue
        return pw


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-user")
    c.add_argument("--email", required=True)
    c.add_argument("--name", required=True)
    c.add_argument("--admin", action="store_true")
    r = sub.add_parser("reset-password")
    r.add_argument("--email", required=True)
    args = p.parse_args(argv)

    init_db()
    db = SessionLocal()
    try:
        email = args.email.lower().strip()
        existing = db.query(User).filter(User.email == email).first()
        if args.cmd == "create-user":
            if existing:
                print(f"User {email} already exists.", file=sys.stderr)
                return 1
            db.add(User(email=email, name=args.name, role="admin" if args.admin else "technician",
                        password_hash=hash_password(_ask_password())))
            db.commit()
            print(f"Created {'admin' if args.admin else 'technician'} {email}")
        elif args.cmd == "reset-password":
            if not existing:
                print(f"No user {email}.", file=sys.stderr)
                return 1
            existing.password_hash = hash_password(_ask_password())
            db.commit()
            print(f"Password updated for {email}")
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
