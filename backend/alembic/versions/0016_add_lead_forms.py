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
    op.add_column("leads", sa.Column("form_id", sa.Uuid(), sa.ForeignKey("lead_forms.id", ondelete="SET NULL"), nullable=True))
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
    op.drop_column("leads", "form_id")
    op.drop_index("ix_lead_forms_org", table_name="lead_forms")
    op.drop_table("lead_forms")