"""platform admin console: company status and plans, support sessions, platform audit log

Revision ID: 0021
Revises: 0020
"""

import sqlalchemy as sa
from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

# Tables the platform console may COUNT across companies (read-only; see app/db/tenancy.py bind_platform).
PLATFORM_READ = ("leads", "documents", "activity_logs")


def upgrade() -> None:
    op.add_column("organizations", sa.Column("status", sa.String(12), nullable=False, server_default="active"))
    op.add_column("organizations", sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("organizations", sa.Column("suspended_reason", sa.String(300), nullable=True))
    op.add_column("organizations", sa.Column("plan", sa.String(12), nullable=False, server_default="free"))
    op.add_column("organizations", sa.Column("member_limit", sa.Integer(), nullable=True))
    op.add_column("organizations", sa.Column("lead_limit", sa.Integer(), nullable=True))
    op.add_column("organizations", sa.Column("document_limit", sa.Integer(), nullable=True))
    op.add_column("profiles", sa.Column("is_platform_admin", sa.Boolean(), nullable=False, server_default=sa.false()))
    if op.get_bind().dialect.name == "postgresql":  # SQLite can't add constraints to an existing table
        op.create_check_constraint("ck_org_status", "organizations", "status IN ('active','suspended')")
        op.create_check_constraint("ck_org_plan", "organizations", "plan IN ('free','pro','enterprise')")

    op.create_table(
        "support_sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("admin_id", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("reason", sa.String(300), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_support_sessions_org", "support_sessions", ["organization_id", "created_at"])

    op.create_table(
        "platform_audit_log",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("actor_id", sa.Uuid(), nullable=True),
        sa.Column("actor_email", sa.String(254), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        sa.Column("organization_name", sa.String(120), nullable=True),
        sa.Column("session_id", sa.Uuid(), nullable=True),
        sa.Column("action", sa.String(60), nullable=False),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_platform_audit_org", "platform_audit_log", ["organization_id", "created_at"])
    op.create_index("ix_platform_audit_created", "platform_audit_log", ["created_at"])

    if op.get_bind().dialect.name == "postgresql":
        # Extra SELECT-only policies: with `app.platform = 'on'` (set only by the platform console's own
        # dependency) the console can count rows across companies. Nothing can be written through them.
        for t in PLATFORM_READ:
            op.execute(f"CREATE POLICY platform_read ON {t} FOR SELECT USING (current_setting('app.platform', true) = 'on')")


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        for t in PLATFORM_READ:
            op.execute(f"DROP POLICY IF EXISTS platform_read ON {t}")
        op.drop_constraint("ck_org_plan", "organizations")
        op.drop_constraint("ck_org_status", "organizations")
    op.drop_index("ix_platform_audit_created", table_name="platform_audit_log")
    op.drop_index("ix_platform_audit_org", table_name="platform_audit_log")
    op.drop_table("platform_audit_log")
    op.drop_index("ix_support_sessions_org", table_name="support_sessions")
    op.drop_table("support_sessions")
    op.drop_column("profiles", "is_platform_admin")
    for col in ("document_limit", "lead_limit", "member_limit", "plan", "suspended_reason", "suspended_at", "status"):
        op.drop_column("organizations", col)