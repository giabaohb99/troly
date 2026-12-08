"""QĐ-69: bài Cốt lõi của sách (tab_book_digest), báo câu sai (tab_book_digest_report), lượt AI `book_digest`.

Revision ID: 0032_book_digest
Revises: 0031_stock_alert
Create Date: 2026-12-08 10:00
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0032_book_digest"
down_revision = "0031_stock_alert"
branch_labels = None
depends_on = None

OLD_AI = (
    "'chat','compaction','bank_extract','file_extract','trip_extract','trip_evaluate','eval','session_title',"
    "'memory_extract','book_metadata','book_summary','book_lookup'"
)


def upgrade() -> None:
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(
        f"ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose CHECK (purpose IN ({OLD_AI},'book_digest'))"
    )
    op.create_table(
        "tab_book_digest",
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("status", sa.Text(), server_default="processing", nullable=False),
        sa.Column("kind", sa.Text(), server_default="knowledge", nullable=False),
        sa.Column("progress", postgresql.JSONB(), nullable=True),
        sa.Column("content", postgresql.JSONB(), nullable=True),
        sa.Column("stats", postgresql.JSONB(), nullable=True),
        sa.Column(
            "requested_by", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("status IN ('processing', 'ready', 'failed')", name="ck_tab_book_digest_status"),
        sa.CheckConstraint(
            "kind IN ('knowledge', 'history', 'fiction', 'biography', 'collection')",
            name="ck_tab_book_digest_kind",
        ),
    )
    op.create_table(
        "tab_book_digest_report",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("sentence_id", sa.Text(), nullable=False),
        sa.Column("sentence", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_tab_book_digest_report_user_id", "tab_book_digest_report", ["user_id"])
    op.create_index("ix_tab_book_digest_report_book_id", "tab_book_digest_report", ["book_id"])


def downgrade() -> None:
    op.drop_table("tab_book_digest_report")
    op.drop_table("tab_book_digest")
    op.execute("DELETE FROM tab_ai_run WHERE purpose = 'book_digest'")
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(f"ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose CHECK (purpose IN ({OLD_AI}))")
