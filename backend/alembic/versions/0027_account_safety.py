"""Account safety: token versions (sign out everywhere) and email verification.

Existing accounts start unverified, because nobody has proved their address yet. Nothing is locked for them.
"""

import sqlalchemy as sa
from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("profiles", sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("profiles", sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("profiles") as batch:
        batch.drop_column("email_verified_at")
        batch.drop_column("token_version")
