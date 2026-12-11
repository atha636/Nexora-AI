import sqlalchemy as sa
from app.db.session import engine

with engine.begin() as conn:
    conn.execute(sa.text(
        "ALTER TABLE invitations ADD COLUMN custom_role_id CHAR(32) "
        "REFERENCES roles(id) ON DELETE SET NULL"
    ))

cols = [c["name"] for c in sa.inspect(engine).get_columns("invitations")]
print("invitations.custom_role_id:", "custom_role_id" in cols)