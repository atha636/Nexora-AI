"""custom roles with editable permissions

Revision ID: 0019
Revises: 0018
"""

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"


def _add_link(table: str, column: str, target: str) -> None:
    """A nullable UUID column pointing at `target.id`. Alembic can't add a foreign key to an existing SQLite
    table, but SQLite itself accepts one written as part of the new column."""
    if op.get_bind().dialect.name == "sqlite":
        op.execute(f"ALTER TABLE {table} ADD COLUMN {column} CHAR(32) REFERENCES {target}(id) ON DELETE SET NULL")
    else:
        op.add_column(table, sa.Column(column, sa.Uuid(), sa.ForeignKey(f"{target}.id", ondelete="SET NULL"), nullable=True))


def _drop_column(table: str, column: str) -> None:
    with op.batch_alter_table(table) as batch:  # SQLite has to rebuild the table to drop a linked column
        batch.drop_column(column)


def upgrade() -> None:
    op.create_table(
        "roles",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("description", sa.String(200), nullable=True),
        sa.Column("permissions", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("organization_id", "name", name="uq_role_org_name"),
    )
    op.create_index("ix_roles_org", "roles", ["organization_id"])
    _add_link("organization_members", "custom_role_id", "roles")
    op.create_index("ix_organization_members_custom_role_id", "organization_members", ["custom_role_id"])
    _add_link("invitations", "custom_role_id", "roles")
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE roles ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE roles FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON roles USING (organization_id = {CURRENT_ORG}) "
            f"WITH CHECK (organization_id = {CURRENT_ORG})"
        )


def downgrade() -> None:
    _drop_column("invitations", "custom_role_id")
    op.drop_index("ix_organization_members_custom_role_id", table_name="organization_members")
    _drop_column("organization_members", "custom_role_id")
    op.drop_index("ix_roles_org", table_name="roles")
    op.drop_table("roles")