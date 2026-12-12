import sqlalchemy as sa
from app.db import models  # noqa: F401
from app.db.session import Base, engine

Base.metadata.create_all(engine)  # creates the three new tables if missing
cols = lambda t: [c["name"] for c in sa.inspect(engine).get_columns(t)]
for table, col, ddl in [
    ("leads", "team_id", "team_id CHAR(32) REFERENCES teams(id) ON DELETE SET NULL"),
    ("roles", "lead_scope", "lead_scope VARCHAR(10) NOT NULL DEFAULT 'all'"),
    ("organizations", "employee_lead_scope", "employee_lead_scope VARCHAR(10) NOT NULL DEFAULT 'all'"),
]:
    if col not in cols(table):
        with engine.begin() as c:
            c.execute(sa.text(f"ALTER TABLE {table} ADD COLUMN {ddl}"))
        print("added", table, col)
print("done")