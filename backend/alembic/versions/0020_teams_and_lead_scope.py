"""teams, assignment rules and who-sees-which-leads

Revision ID: 0020
Revises: 0019
"""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"
TENANT_TABLES = ("teams", "team_members", "assignment_rules")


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
        "teams",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("description", sa.String(200), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("organization_id", "name", name="uq_team_org_name"),
    )
    op.create_index("ix_teams_org", "teams", ["organization_id"])

    op.create_table(
        "team_members",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("teams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("profile_id", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("team_id", "profile_id", name="uq_team_member"),
    )
    op.create_index("ix_team_members_org_profile", "team_members", ["organization_id", "profile_id"])

    op.create_table(
        "assignment_rules",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("city", sa.String(80), nullable=True),
        sa.Column("source", sa.String(80), nullable=True),
        sa.Column("priority", sa.String(10), nullable=True),
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("teams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("mode", sa.String(10), nullable=False, server_default="team"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("mode IN ('team','balanced')", name="ck_rule_mode"),
    )
    op.create_index("ix_assignment_rules_org_pos", "assignment_rules", ["organization_id", "position"])

    _add_link("leads", "team_id", "teams")
    op.create_index("ix_leads_team_id", "leads", ["team_id"])
    op.add_column("roles", sa.Column("lead_scope", sa.String(10), nullable=False, server_default="all"))
    op.add_column("organizations", sa.Column("employee_lead_scope", sa.String(10), nullable=False, server_default="all"))

    if op.get_bind().dialect.name == "postgresql":
        for t in TENANT_TABLES:
            op.execute(f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY")
            op.execute(
                f"CREATE POLICY tenant_isolation ON {t} USING (organization_id = {CURRENT_ORG}) "
                f"WITH CHECK (organization_id = {CURRENT_ORG})"
            )


def downgrade() -> None:
    op.drop_column("organizations", "employee_lead_scope")
    op.drop_column("roles", "lead_scope")
    op.drop_index("ix_leads_team_id", table_name="leads")
    _drop_column("leads", "team_id")
    op.drop_index("ix_assignment_rules_org_pos", table_name="assignment_rules")
    op.drop_table("assignment_rules")
    op.drop_index("ix_team_members_org_profile", table_name="team_members")
    op.drop_table("team_members")
    op.drop_index("ix_teams_org", table_name="teams")
    op.drop_table("teams")