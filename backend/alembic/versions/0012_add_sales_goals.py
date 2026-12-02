"""add monthly sales goals

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"


def upgrade() -> None:
    op.create_table(
        "sales_goals",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("month", sa.String(7), nullable=False),
        sa.Column("metric", sa.String(10), nullable=False),
        sa.Column("target", sa.Numeric(14, 2), nullable=False),
        sa.Column("salesperson_id", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="CASCADE"), nullable=True),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True),
        sa.Column("achieved_notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("metric IN ('revenue', 'deals')", name="ck_goal_metric"),
        sa.CheckConstraint("target > 0", name="ck_goal_target_positive"),
    )
    where_person = sa.text("salesperson_id IS NOT NULL")
    where_team = sa.text("salesperson_id IS NULL")
    op.create_index(
        "uq_goal_person", "sales_goals", ["organization_id", "month", "metric", "salesperson_id"], unique=True,
        postgresql_where=where_person, sqlite_where=where_person,
    )
    op.create_index(
        "uq_goal_team", "sales_goals", ["organization_id", "month", "metric"], unique=True,
        postgresql_where=where_team, sqlite_where=where_team,
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE sales_goals ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE sales_goals FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON sales_goals USING (organization_id = {CURRENT_ORG}) "
            f"WITH CHECK (organization_id = {CURRENT_ORG})"
        )


def downgrade() -> None:
    op.drop_table("sales_goals")