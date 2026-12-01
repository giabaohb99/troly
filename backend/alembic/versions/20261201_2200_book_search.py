"""QĐ-67: tìm trong sách và tra từ khi đọc. Bảng đoạn văn có chỉ mục tìm (`tab_book_para`, lấp từ HTML các chương
đã có), bảng giải thích đã tra (`tab_book_lookup`, dùng chung theo sách và cụm từ), lượt AI `book_lookup`.

Revision ID: 0028_book_search
Revises: 0027_book
Create Date: 2026-12-01 22:00
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0028_book_search"
down_revision = "0027_book"
branch_labels = None
depends_on = None

OLD_AI = (
    "'chat','compaction','bank_extract','file_extract','trip_extract','trip_evaluate','eval','session_title',"
    "'memory_extract','book_metadata','book_summary'"
)


def upgrade() -> None:
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(
        f"ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose CHECK (purpose IN ({OLD_AI},'book_lookup'))"
    )
    op.create_table(
        "tab_book_para",
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("i", sa.Integer(), primary_key=True),
        sa.Column("section_seq", sa.Integer(), nullable=False),
        sa.Column("page", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('troly_vn', text)", persisted=True),
            nullable=True,
        ),
    )
    op.create_index("ix_tab_book_para_search", "tab_book_para", ["search_vector"], postgresql_using="gin")
    op.create_table(
        "tab_book_lookup",
        sa.Column(
            "book_id", sa.BigInteger(), sa.ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("term_key", sa.Text(), primary_key=True),
        sa.Column("mode", sa.Text(), primary_key=True),
        sa.Column("term", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("sources", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("mode IN ('book', 'web')", name="ck_tab_book_lookup_mode"),
    )
    # Lấp đoạn văn từ HTML các chương đã dựng (HTML do máy chủ tạo: chỉ h2, h3, p có data-i, data-page; chữ đã
    # thoát ký tự nên không có dấu <). Không dùng .*? vì regex của Postgres lấy độ tham theo lượng từ đầu tiên.
    op.execute(
        r"""
        INSERT INTO tab_book_para (book_id, i, section_seq, page, kind, text)
        SELECT s.book_id, m[2]::int, s.seq, m[3]::int, m[1],
               replace(replace(replace(m[4], '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
        FROM tab_book_section s,
             regexp_matches(s.html, '<(h2|h3|p) data-i="(\d+)" data-page="(\d+)">([^<]*)</(?:h2|h3|p)>', 'g') AS m
        ON CONFLICT DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_table("tab_book_lookup")
    op.drop_table("tab_book_para")
    op.execute("DELETE FROM tab_ai_run WHERE purpose = 'book_lookup'")
    op.execute("ALTER TABLE tab_ai_run DROP CONSTRAINT ck_tab_ai_run_purpose")
    op.execute(f"ALTER TABLE tab_ai_run ADD CONSTRAINT ck_tab_ai_run_purpose CHECK (purpose IN ({OLD_AI}))")
