"""One-off fix for a dev database built before the pinned-charts round.

    python fix_round_y.py
    alembic stamp 0026
Safe to run twice.
"""
from app.db import models  # noqa: F401
from app.db.models import Base
from app.db.session import engine

Base.metadata.create_all(engine)  # creates the pinned_charts table if missing
print("done. now run: alembic stamp 0026")