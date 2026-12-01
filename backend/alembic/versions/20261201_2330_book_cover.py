"""QĐ-68: ảnh bìa sách dựng từ trang đầu tệp PDF (tab_book.cover_file_id).

Revision ID: 0029_book_cover
Revises: 0028_book_search
Create Date: 2026-12-01 23:30
"""

import sqlalchemy as sa

from alembic import op

revision = "0029_book_cover"
down_revision = "0028_book_search"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "tab_book",
        sa.Column(
            "cover_file_id", sa.BigInteger(), sa.ForeignKey("tab_file.id", ondelete="SET NULL"), nullable=True
        ),
    )


def downgrade() -> None:
    op.drop_column("tab_book", "cover_file_id")
