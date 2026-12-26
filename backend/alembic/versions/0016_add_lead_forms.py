"""public lead-capture forms

Revision ID: 0016
Revises: 0015
"""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"
PUBLIC_SLUG = "nullif(current_setting('app.public_slug', true), '')"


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
        "lead_forms",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("slug", sa.String(64), nullable=False, unique=True),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("description", sa.String(500), nullable=True),
        sa.Column("success_message", sa.String(300), nullable=False),
        sa.Column("ask_phone", sa.Boolean(), nullable=False),
        sa.Column("ask_company", sa.Boolean(), nullable=False),
        sa.Column("ask_city", sa.Boolean(), nullable=False),
        sa.Column("ask_message", sa.Boolean(), nullable=False),
        sa.Column("default_priority", sa.String(10), nullable=False),
        sa.Column("assigned_to", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_lead_forms_org", "lead_forms", ["organization_id"])
    _add_link("leads", "form_id", "lead_forms")
    op.create_index("ix_leads_form_id", "leads", ["form_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE lead_forms ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE lead_forms FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON lead_forms USING (organization_id = {CURRENT_ORG}) "
            f"WITH CHECK (organization_id = {CURRENT_ORG})"
        )
        # The one place a visitor with no organization yet may read: a single ACTIVE form, by its exact slug.
        op.execute(f"CREATE POLICY public_lookup ON lead_forms FOR SELECT USING (is_active AND slug = {PUBLIC_SLUG})")


def downgrade() -> None:
    op.drop_index("ix_leads_form_id", table_name="leads")
    _drop_column("leads", "form_id")
    op.drop_index("ix_lead_forms_org", table_name="lead_forms")
    op.drop_table("lead_forms")