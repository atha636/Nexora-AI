"""two-factor login: authenticator secret on profiles and one-time backup codes

Revision ID: 0017
Revises: 0016
"""

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("profiles", sa.Column("totp_secret_enc", sa.String(200), nullable=True))
    op.add_column("profiles", sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("profiles", sa.Column("totp_last_step", sa.Integer(), nullable=True))
    op.create_table(
        "backup_codes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("profile_id", sa.Uuid(), sa.ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_backup_codes_profile", "backup_codes", ["profile_id"])
    if op.get_bind().dialect.name == "postgresql":
        # Like profiles: a person-level table with no organization, open to the restricted app role only.
        op.execute("ALTER TABLE backup_codes ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE backup_codes FORCE ROW LEVEL SECURITY")
        op.execute(
            """
            DO $$ BEGIN
              IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_app') THEN
                CREATE POLICY app_access ON backup_codes TO nexora_app USING (true) WITH CHECK (true);
              END IF;
            END $$;
            """
        )


def downgrade() -> None:
    op.drop_index("ix_backup_codes_profile", table_name="backup_codes")
    op.drop_table("backup_codes")
    op.drop_column("profiles", "totp_last_step")
    op.drop_column("profiles", "totp_enabled")
    op.drop_column("profiles", "totp_secret_enc")