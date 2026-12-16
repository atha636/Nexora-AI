"""One-off fix for a dev database built before the assistant-memory round.

    python fix_round_w.py
    alembic stamp 0023
Safe to run twice.
"""
from app.db import models  # noqa: F401
from app.db.models import Base
from app.db.session import engine

Base.metadata.create_all(engine)  # creates the assistant_memories table if missing
print("done. now run: alembic stamp 0023")