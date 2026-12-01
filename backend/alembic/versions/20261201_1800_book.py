"""QĐ-65: kho sách PDF (tab_book, tab_book_page, tab_book_annotation), tệp mục đích `book`,
lượt AI `book_extract` (gợi ý tên, tác giả, thể loại) và `book_summary` (tóm tắt cả sách).

Revision ID: 0027_book
Revises: 0026_gym_username
Create Date: 2026-12-01 18:00
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0027_book"
down_revision = "0026_gym_username"
branch_labels = None
depends_on = None

OLD_AI = (
    "'chat','compaction','bank_extract','file_extract','trip_extract','trip_evaluate','eval','session_title',"
    "'memory_extract'"
)
OLD_FILE = "'chat_attachment','voice','document','trip_source','trip_export','report_export','other'"


def upgrade() -> None:
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(
        "ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose "
        f"CHECK (purpose IN ({OLD_AI},'book_extract','book_summary'))"
    )
    op.execute("ALTER TABLE tab_file DROP CONSTRAINT ck_tab_file_purpose")
    op.execute(f"ALTER TABLE tab_file ADD CONSTRAINT ck_tab_file_purpose CHECK (purpose IN ({OLD_FILE},'book'))")

    op.create_table(
        "tab_book",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("file_id", sa.BigInteger(), sa.ForeignKey("tab_file.id", ondelete="SET NULL"), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("author", sa.Text(), nullable=True),
        sa.Column("genre", sa.Text(), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("language", sa.Text(), nullable=True),
        sa.Column("search_key", sa.Text(), server_default="", nullable=False),
        sa.Column("source", sa.Text(), server_default="upload", nullable=False),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default="processing", nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column("text_pages", sa.Integer(), server_default="0", nullable=False),
        sa.Column("outline", postgresql.JSONB(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("meta_edited_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_page", sa.Integer(), server_default="1", nullable=False),
        sa.Column("last_offset", sa.Float(), server_default="0", nullable=False),
        sa.Column("last_read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("source IN ('upload', 'chat', 'gutenberg', 'archive')", name="ck_tab_book_source"),
        sa.CheckConstraint("status IN ('processing', 'ready', 'failed')", name="ck_tab_book_status"),
    )
    op.create_index("ix_tab_book_user_id", "tab_book", ["user_id"])
    op.create_index(
        "ix_tab_book_live",
        "tab_book",
        ["user_id", sa.text("updated_at DESC")],
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.create_table(
        "tab_book_page",
        sa.Column("book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("page_no", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('troly_vn', content)", persisted=True),
            nullable=True,
        ),
    )
    op.create_index("ix_tab_book_page_user_id", "tab_book_page", ["user_id"])
    op.create_index("ix_tab_book_page_search", "tab_book_page", ["search_vector"], postgresql_using="gin")

    op.create_table(
        "tab_book_annotation",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("page_no", sa.Integer(), nullable=False),
        sa.Column("color", sa.Text(), nullable=True),
        sa.Column("quote", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("rects", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("kind IN ('bookmark', 'highlight', 'note')", name="ck_tab_book_annotation_kind"),
        sa.CheckConstraint(
            "color IS NULL OR color IN ('yellow', 'green', 'blue', 'pink', 'purple')",
            name="ck_tab_book_annotation_color",
        ),
        sa.CheckConstraint("page_no > 0", name="ck_tab_book_annotation_page_positive"),
    )
    op.create_index("ix_tab_book_annotation_user_id", "tab_book_annotation", ["user_id"])
    op.create_index("ix_tab_book_annotation_book", "tab_book_annotation", ["book_id", "page_no"])


def downgrade() -> None:
    op.drop_table("tab_book_annotation")
    op.drop_table("tab_book_page")
    op.drop_table("tab_book")
    op.execute("DELETE FROM tab_file WHERE purpose = 'book'")
    op.execute("ALTER TABLE tab_file DROP CONSTRAINT ck_tab_file_purpose")
    op.execute(f"ALTER TABLE tab_file ADD CONSTRAINT ck_tab_file_purpose CHECK (purpose IN ({OLD_FILE}))")
    op.execute("DELETE FROM tab_ai_run WHERE purpose IN ('book_extract','book_summary')")
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(f"ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose CHECK (purpose IN ({OLD_AI}))")
