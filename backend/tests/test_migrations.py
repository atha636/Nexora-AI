"""A fresh clone runs `alembic upgrade head` on SQLite (the README's quick start). It must work, and give the
tables and columns the models expect."""

import os
import subprocess
import sys
from pathlib import Path

from sqlalchemy import create_engine, inspect

from app.db.session import Base

BACKEND = Path(__file__).resolve().parents[1]


def alembic(url: str, *args: str) -> None:
    r = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND, env={**os.environ, "DATABASE_URL": url}, capture_output=True, text=True, timeout=120,
    )
    assert r.returncode == 0, r.stderr[-3000:]


def schema(url: str) -> dict[str, set[str]]:
    engine = create_engine(url)
    try:
        insp = inspect(engine)
        return {t: {c["name"] for c in insp.get_columns(t)} for t in insp.get_table_names() if t != "alembic_version"}
    finally:
        engine.dispose()


def test_migrations_build_the_schema_on_sqlite_and_reverse(tmp_path):
    url = f"sqlite:///{(tmp_path / 'fresh.db').as_posix()}"
    alembic(url, "upgrade", "head")
    built = schema(url)
    for name, table in Base.metadata.tables.items():
        assert built.get(name) == {c.name for c in table.columns}, name
    alembic(url, "downgrade", "base")
    assert schema(url) == {}
    alembic(url, "upgrade", "head")