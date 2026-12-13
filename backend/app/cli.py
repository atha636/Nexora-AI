"""Command-line tools for whoever runs the Nexora platform.

    python -m app.cli platform-admin add someone@example.com
    python -m app.cli platform-admin remove someone@example.com
    python -m app.cli platform-admin list

Platform admin is the ONE permission that can't be granted through the website or the API, on purpose: whoever can
run this command already controls the server. The person must have an account, and the console only opens once
they have switched on two-factor sign-in (Settings → Security).
"""

import argparse
import sys

from sqlalchemy import select

from app.db.models import Profile
from app.db.session import SessionLocal


def _find(db, email: str) -> Profile | None:
    return db.scalar(select(Profile).where(Profile.email == email.strip().lower()))


def platform_admin(action: str, email: str | None) -> int:
    with SessionLocal() as db:
        if action == "list":
            rows = db.scalars(select(Profile).where(Profile.is_platform_admin.is_(True)).order_by(Profile.email)).all()
            for p in rows:
                print(f"{p.email}  ({p.full_name})  two-factor: {'on' if p.totp_enabled else 'OFF - console stays locked'}")
            if not rows:
                print("No platform admins yet.")
            return 0
        if not email:
            print("An email address is required.")
            return 2
        user = _find(db, email)
        if user is None:
            print(f"No account with the email {email}. They need to sign up first.")
            return 1
        user.is_platform_admin = action == "add"
        db.commit()
        if action == "add":
            print(f"{user.email} is now a platform admin.")
            if not user.totp_enabled:
                print("They must turn on two-factor sign-in (Settings → Security) before the console will open.")
        else:
            print(f"{user.email} is no longer a platform admin.")
        return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    pa = sub.add_parser("platform-admin", help="Choose who can open the platform console")
    pa.add_argument("action", choices=["add", "remove", "list"])
    pa.add_argument("email", nargs="?")
    args = parser.parse_args(argv)
    return platform_admin(args.action, args.email)


if __name__ == "__main__":
    sys.exit(main())