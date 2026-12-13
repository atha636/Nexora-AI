"""One-off fix for a dev database that was built before Round U.

Creates the two new tables and adds the new columns, then you mark the database as migrated:
    python fix_round_u.py
    alembic stamp 0021
Safe to run twice: it only adds what is missing.
"""
import sqlalchemy as sa

from app.db import models  # noqa: F401  (registers every table)
from app.db.models import Base
from app.db.session import engine

COLUMNS = {
    "organizations": [
        ("status", "VARCHAR(12) NOT NULL DEFAULT 'active'"),
        ("suspended_at", "TIMESTAMP NULL"),
        ("suspended_reason", "VARCHAR(300) NULL"),
        ("plan", "VARCHAR(12) NOT NULL DEFAULT 'free'"),
        ("member_limit", "INTEGER NULL"),
        ("lead_limit", "INTEGER NULL"),
        ("document_limit", "INTEGER NULL"),
    ],
    "profiles": [("is_platform_admin", "BOOLEAN NOT NULL DEFAULT 0")],
}

Base.metadata.create_all(engine)  # creates support_sessions and platform_audit_log if missing
print("tables checked")

with engine.begin() as conn:
    inspector = sa.inspect(conn)
    for table, cols in COLUMNS.items():
        have = {c["name"] for c in inspector.get_columns(table)}
        for name, ddl in cols:
            if name in have:
                print(f"  {table}.{name}: already there")
                continue
            if engine.dialect.name == "postgresql":
                ddl = ddl.replace("DEFAULT 0", "DEFAULT false").replace("TIMESTAMP NULL", "TIMESTAMPTZ NULL")
            conn.execute(sa.text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
            print(f"  {table}.{name}: added")
print("done. now run: alembic stamp 0021")