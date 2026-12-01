"""QĐ-65: kho sách dùng chung (tab_book, tab_book_series, tab_book_author, tab_book_author_link, tab_book_page,
tab_book_section); vị trí đọc và ghi chú riêng từng người (tab_book_progress, tab_book_annotation); tệp mục đích
`book`; lượt AI `book_metadata` (gợi ý thông tin sách) và `book_summary` (tóm tắt cả sách).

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


def _ts() -> list:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(
        "ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose "
        f"CHECK (purpose IN ({OLD_AI},'book_metadata','book_summary'))"
    )
    op.execute("ALTER TABLE tab_file DROP CONSTRAINT ck_tab_file_purpose")
    op.execute(
        f"ALTER TABLE tab_file ADD CONSTRAINT ck_tab_file_purpose CHECK (purpose IN ({OLD_FILE},'book'))"
    )

    op.create_table(
        "tab_book_author",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("name_key", sa.Text(), nullable=False),
        *_ts(),
        sa.UniqueConstraint("name_key", name="uq_tab_book_author_name_key"),
    )
    op.create_table(
        "tab_book_series",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column(
            "uploaded_by", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_ts(),
    )
    op.create_table(
        "tab_book",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "uploaded_by", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column(
            "file_id", sa.BigInteger(), sa.ForeignKey("tab_file.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column(
            "series_id",
            sa.BigInteger(),
            sa.ForeignKey("tab_book_series.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("volume_no", sa.Integer(), nullable=True),
        sa.Column("page_start", sa.Integer(), nullable=True),
        sa.Column("page_end", sa.Integer(), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("translator", sa.Text(), nullable=True),
        sa.Column("genre", sa.Text(), nullable=True),
        sa.Column("genre_pending", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("language", sa.Text(), nullable=True),
        sa.Column("meta_source", sa.Text(), server_default="file", nullable=False),
        sa.Column("search_key", sa.Text(), server_default="", nullable=False),
        sa.Column("source", sa.Text(), server_default="upload", nullable=False),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default="processing", nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column("text_pages", sa.Integer(), server_default="0", nullable=False),
        sa.Column("ocr_pages", sa.Integer(), server_default="0", nullable=False),
        sa.Column("outline", postgresql.JSONB(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_ts(),
        sa.CheckConstraint(
            "source IN ('upload', 'chat', 'gutenberg', 'archive', 'import')", name="ck_tab_book_source"
        ),
        sa.CheckConstraint("status IN ('processing', 'ready', 'failed')", name="ck_tab_book_status"),
        sa.CheckConstraint("meta_source IN ('file', 'ai', 'user')", name="ck_tab_book_meta_source"),
    )
    op.create_index("ix_tab_book_uploaded_by", "tab_book", ["uploaded_by"])
    op.create_index("ix_tab_book_series", "tab_book", ["series_id", "volume_no"])
    op.create_index(
        "ix_tab_book_live",
        "tab_book",
        [sa.text("updated_at DESC")],
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.create_table(
        "tab_book_author_link",
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "author_id",
            sa.BigInteger(),
            sa.ForeignKey("tab_book_author.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("seq", sa.Integer(), server_default="0", nullable=False),
    )
    op.create_index("ix_tab_book_author_link_author_id", "tab_book_author_link", ["author_id"])

    op.create_table(
        "tab_book_page",
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("page_no", sa.Integer(), primary_key=True),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('troly_vn', content)", persisted=True),
            nullable=True,
        ),
    )
    op.create_index("ix_tab_book_page_search", "tab_book_page", ["search_vector"], postgresql_using="gin")

    op.create_table(
        "tab_book_section",
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("seq", sa.Integer(), primary_key=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("page_from", sa.Integer(), nullable=False),
        sa.Column("page_to", sa.Integer(), nullable=False),
        sa.Column("p_from", sa.Integer(), nullable=False),
        sa.Column("p_to", sa.Integer(), nullable=False),
        sa.Column("chars", sa.Integer(), nullable=False),
        sa.Column("html", sa.Text(), nullable=False),
    )

    op.create_table(
        "tab_book_scan",
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("page_no", sa.Integer(), primary_key=True),
        sa.Column("data", postgresql.JSONB(), nullable=False),
    )

    op.create_table(
        "tab_book_progress",
        sa.Column(
            "user_id", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("section_seq", sa.Integer(), nullable=False),
        sa.Column("paragraph", sa.Integer(), nullable=False),
        sa.Column("page", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_tab_book_progress_book_id", "tab_book_progress", ["book_id"])

    op.create_table(
        "tab_book_annotation",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id", sa.BigInteger(), sa.ForeignKey("tab_user.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("section_seq", sa.Integer(), nullable=False),
        sa.Column("start_p", sa.Integer(), nullable=False),
        sa.Column("start_off", sa.Integer(), server_default="0", nullable=False),
        sa.Column("end_p", sa.Integer(), nullable=False),
        sa.Column("end_off", sa.Integer(), server_default="0", nullable=False),
        sa.Column("page", sa.Integer(), nullable=False),
        sa.Column("color", sa.Text(), nullable=True),
        sa.Column("quote", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        *_ts(),
        sa.CheckConstraint("kind IN ('bookmark', 'highlight', 'note')", name="ck_tab_book_annotation_kind"),
        sa.CheckConstraint(
            "color IS NULL OR color IN ('yellow', 'green', 'blue', 'pink', 'purple')",
            name="ck_tab_book_annotation_color",
        ),
        sa.CheckConstraint("start_p >= 0 AND end_p >= start_p", name="ck_tab_book_annotation_range"),
    )
    op.create_index("ix_tab_book_annotation_user_id", "tab_book_annotation", ["user_id"])
    op.create_index("ix_tab_book_annotation_book", "tab_book_annotation", ["user_id", "book_id", "start_p"])


def downgrade() -> None:
    for table in (
        "tab_book_annotation",
        "tab_book_progress",
        "tab_book_scan",
        "tab_book_section",
        "tab_book_page",
        "tab_book_author_link",
        "tab_book",
        "tab_book_series",
        "tab_book_author",
    ):
        op.drop_table(table)
    op.execute("DELETE FROM tab_file WHERE purpose = 'book'")
    op.execute("ALTER TABLE tab_file DROP CONSTRAINT ck_tab_file_purpose")
    op.execute(f"ALTER TABLE tab_file ADD CONSTRAINT ck_tab_file_purpose CHECK (purpose IN ({OLD_FILE}))")
    op.execute("DELETE FROM tab_ai_run WHERE purpose IN ('book_metadata','book_summary')")
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(f"ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose CHECK (purpose IN ({OLD_AI}))")
