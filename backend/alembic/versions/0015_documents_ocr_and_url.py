"""documents: OCR page count and source web address

Revision ID: 0015
Revises: 0014
"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("ocr_pages", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("documents", sa.Column("source_url", sa.String(2048), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "source_url")
    op.drop_column("documents", "ocr_pages")