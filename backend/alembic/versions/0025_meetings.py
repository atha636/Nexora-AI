"""meetings: calls and visits with a lead, plus the approved AI summary

Revision ID: 0025
Revises: 0024
"""

import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"


def upgrade() -> None:
    op.create_table(
        "meetings",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("lead_id", sa.Uuid(), sa.ForeignKey("leads.id", ondelete="CASCADE"), nullable=False),
        sa.Column("organizer_id", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("location", sa.String(200), nullable=True),
        sa.Column("agenda", sa.String(1000), nullable=True),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("summary", sa.String(2000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('scheduled', 'done', 'cancelled')", name="ck_meeting_status"),
        sa.CheckConstraint("duration_minutes BETWEEN 5 AND 480", name="ck_meeting_duration"),
    )
    op.create_index("ix_meetings_org_start", "meetings", ["organization_id", "starts_at"])
    op.create_index("ix_meetings_lead", "meetings", ["lead_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE meetings ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE meetings FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON meetings USING (organization_id = {CURRENT_ORG}) "
            f"WITH CHECK (organization_id = {CURRENT_ORG})"
        )


def downgrade() -> None:
    op.drop_index("ix_meetings_lead", table_name="meetings")
    op.drop_index("ix_meetings_org_start", table_name="meetings")
    op.drop_table("meetings")