"""company branding (logo, colour) and invite links

Revision ID: 0018
Revises: 0017
"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"
INVITE_HASH = "nullif(current_setting('app.invite_hash', true), '')"


def upgrade() -> None:
    op.add_column("organizations", sa.Column("brand_color", sa.String(7), nullable=True))
    op.add_column("organizations", sa.Column("logo_data", sa.LargeBinary(), nullable=True))
    op.add_column("organizations", sa.Column("logo_updated_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "invitations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("invited_by", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('owner', 'admin', 'manager', 'employee')", name="ck_invitation_role"),
    )
    op.create_index("ix_invitations_org", "invitations", ["organization_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE invitations ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE invitations FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON invitations USING (organization_id = {CURRENT_ORG}) "
            f"WITH CHECK (organization_id = {CURRENT_ORG})"
        )
        # A person who has the link (and no account yet) may read exactly that one invitation, by its hash.
        op.execute(f"CREATE POLICY public_lookup ON invitations FOR SELECT USING (token_hash = {INVITE_HASH})")


def downgrade() -> None:
    op.drop_index("ix_invitations_org", table_name="invitations")
    op.drop_table("invitations")
    op.drop_column("organizations", "logo_updated_at")
    op.drop_column("organizations", "logo_data")
    op.drop_column("organizations", "brand_color")