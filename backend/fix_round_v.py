"""One-off fix for a dev database built before Round V (custom lead fields).

    python fix_round_v.py
    alembic stamp 0022
Safe to run twice.
"""
import sqlalchemy as sa

from app.db import models  # noqa: F401
from app.db.models import Base
from app.db.session import engine

Base.metadata.create_all(engine)  # creates the custom_fields table if missing
print("tables checked")
with engine.begin() as conn:
    have = {c["name"] for c in sa.inspect(conn).get_columns("leads")}
    if "custom_data" in have:
        print("  leads.custom_data: already there")
    else:
        conn.execute(sa.text("ALTER TABLE leads ADD COLUMN custom_data JSON NOT NULL DEFAULT '{}'"))
        print("  leads.custom_data: added")
print("done. now run: alembic stamp 0022")