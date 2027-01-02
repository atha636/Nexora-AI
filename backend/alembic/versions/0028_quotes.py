"""quotes and invoices

Revision ID: 0028
Revises: 0027
"""

import sqlalchemy as sa
from alembic import op

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"


def upgrade() -> None:
    def link(name: str, target: str) -> sa.Column:
        return sa.Column(name, sa.Uuid(), sa.ForeignKey(target, ondelete="SET NULL"), nullable=True)

    when = sa.DateTime(timezone=True)
    op.create_table(
        "quotes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        link("lead_id", "leads.id"),
        link("created_by", "profiles.id"),
        link("sale_id", "sales.id"),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("invoice_seq", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("customer_name", sa.String(120), nullable=False),
        sa.Column("customer_company", sa.String(120), nullable=True),
        sa.Column("customer_email", sa.String(254), nullable=True),
        sa.Column("seller_details", sa.String(600), nullable=False),
        sa.Column("notes", sa.String(1000), nullable=False),
        sa.Column("items", sa.JSON(), nullable=False),
        sa.Column("tax_percent", sa.Numeric(5, 2), nullable=False),
        sa.Column("subtotal", sa.Numeric(12, 2), nullable=False),
        sa.Column("tax", sa.Numeric(12, 2), nullable=False),
        sa.Column("total", sa.Numeric(12, 2), nullable=False),
        sa.Column("valid_until", sa.Date(), nullable=True),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("accepted_at", when, nullable=True),
        sa.Column("invoiced_at", when, nullable=True),
        sa.Column("paid_at", when, nullable=True),
        sa.Column("created_at", when, nullable=False),
        sa.CheckConstraint("status IN ('draft', 'sent', 'accepted', 'declined')", name="ck_quote_status"),
        sa.UniqueConstraint("organization_id", "seq", name="uq_quotes_org_seq"),
        sa.UniqueConstraint("organization_id", "invoice_seq", name="uq_quotes_org_invoice_seq"),
    )
    op.create_index("ix_quotes_org_created", "quotes", ["organization_id", "created_at"])
    op.create_index("ix_quotes_lead_id", "quotes", ["lead_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE quotes ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE quotes FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON quotes USING (organization_id = {CURRENT_ORG}) "
            f"WITH CHECK (organization_id = {CURRENT_ORG})"
        )


def downgrade() -> None:
    op.drop_table("quotes")
