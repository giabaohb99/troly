"""Kho sách (QĐ-65): sách dùng chung mọi tài khoản; vị trí đọc, ghi chú, highlight riêng từng người.

Sách đọc bằng bản HTML trích từ PDF (`tab_book_section`, chia theo chương), PDF gốc giữ nguyên trên R2 để tải về.
Bộ nhiều tập: một tệp PDF, mỗi tập một sách trỏ cùng tệp với khoảng trang riêng.
"""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, TimestampMixin, UserOwnedMixin

SOURCES = ("upload", "chat", "gutenberg", "archive", "import")
STATUSES = ("processing", "ready", "failed")
META_SOURCES = ("file", "ai", "user")
KINDS = ("bookmark", "highlight", "note")
COLORS = ("yellow", "green", "blue", "pink", "purple")


class BookAuthor(TimestampMixin, Base):
    __tablename__ = "tab_book_author"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text)
    # Tên bỏ dấu, chữ thường: gộp trùng "Yuval Noah Harari" và "yuval noah harari".
    name_key: Mapped[str] = mapped_column(Text, unique=True)


class BookSeries(TimestampMixin, Base):
    __tablename__ = "tab_book_series"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(Text)
    uploaded_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_user.id", ondelete="SET NULL")
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Book(TimestampMixin, Base):
    __tablename__ = "tab_book"
    __table_args__ = (
        CheckConstraint(f"source IN {SOURCES}", name="source"),
        CheckConstraint(f"status IN {STATUSES}", name="status"),
        CheckConstraint(f"meta_source IN {META_SOURCES}", name="meta_source"),
        Index("ix_tab_book_live", text("updated_at DESC"), postgresql_where=text("deleted_at IS NULL")),
        Index("ix_tab_book_series", "series_id", "volume_no"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    # Người đưa sách vào kho: cùng chủ tài khoản là người sửa, xóa được.
    uploaded_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_user.id", ondelete="SET NULL"), index=True
    )
    file_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("tab_file.id", ondelete="SET NULL"))
    # Ảnh bìa JPEG nhỏ dựng từ trang đầu tệp PDF (QĐ-68); bộ nhiều tập dùng ảnh bìa của tập 1.
    cover_file_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_file.id", ondelete="SET NULL")
    )
    series_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_book_series.id", ondelete="CASCADE")
    )
    volume_no: Mapped[int | None] = mapped_column(Integer)
    # Khoảng trang của sách trong tệp PDF (bộ nhiều tập); null là cả tệp.
    page_start: Mapped[int | None] = mapped_column(Integer)
    page_end: Mapped[int | None] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(Text)
    translator: Mapped[str | None] = mapped_column(Text)
    genre: Mapped[str | None] = mapped_column(Text)
    # AI đề xuất thể loại ngoài danh sách có sẵn: chờ người tải lên hoặc chủ duyệt.
    genre_pending: Mapped[bool] = mapped_column(Boolean, server_default="false")
    description: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(Text)
    # Thông tin lấy từ đâu: file (tên tệp, siêu dữ liệu PDF), ai (AI gợi ý), user (người sửa tay).
    meta_source: Mapped[str] = mapped_column(Text, server_default="file")
    search_key: Mapped[str] = mapped_column(Text, server_default="")
    source: Mapped[str] = mapped_column(Text, server_default="upload")
    source_url: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="processing")
    page_count: Mapped[int | None] = mapped_column(Integer)
    text_pages: Mapped[int] = mapped_column(Integer, server_default="0")
    ocr_pages: Mapped[int] = mapped_column(Integer, server_default="0")
    outline: Mapped[list | None] = mapped_column(JSONB)
    summary: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BookAuthorLink(Base):
    __tablename__ = "tab_book_author_link"

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    author_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book_author.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    seq: Mapped[int] = mapped_column(Integer, server_default="0")


class BookPage(Base):
    """Chữ thô từng trang (trang tính trong sách): trợ lý tìm và trích theo trang."""

    __tablename__ = "tab_book_page"
    __table_args__ = (Index("ix_tab_book_page_search", "search_vector", postgresql_using="gin"),)

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    page_no: Mapped[int] = mapped_column(Integer, primary_key=True)
    content: Mapped[str] = mapped_column(Text)
    search_vector: Mapped[str | None] = mapped_column(
        TSVECTOR, Computed("to_tsvector('troly_vn', content)", persisted=True)
    )


class BookSection(Base):
    """Một chương (hoặc khúc khoảng 40.000 ký tự) ở dạng HTML đã làm sạch; màn đọc tải từng phần."""

    __tablename__ = "tab_book_section"

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(Text)
    page_from: Mapped[int] = mapped_column(Integer)
    page_to: Mapped[int] = mapped_column(Integer)
    # Số thứ tự đoạn (data-i) đầu và cuối của phần: neo vị trí đọc, highlight theo đoạn.
    p_from: Mapped[int] = mapped_column(Integer)
    p_to: Mapped[int] = mapped_column(Integer)
    chars: Mapped[int] = mapped_column(Integer)
    html: Mapped[str] = mapped_column(Text)


class BookProgress(Base):
    __tablename__ = "tab_book_progress"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_user.id", ondelete="CASCADE"), primary_key=True
    )
    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    section_seq: Mapped[int] = mapped_column(Integer)
    paragraph: Mapped[int] = mapped_column(Integer)
    page: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class BookAnnotation(UserOwnedMixin, Base):
    """Đánh dấu, highlight, ghi chú của một người, neo theo đoạn (data-i) và vị trí ký tự trong đoạn."""

    __tablename__ = "tab_book_annotation"
    __table_args__ = (
        CheckConstraint(f"kind IN {KINDS}", name="kind"),
        CheckConstraint(f"color IS NULL OR color IN {COLORS}", name="color"),
        CheckConstraint("start_p >= 0 AND end_p >= start_p", name="range"),
        Index("ix_tab_book_annotation_book", "user_id", "book_id", "start_p"),
    )

    book_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    section_seq: Mapped[int] = mapped_column(Integer)
    start_p: Mapped[int] = mapped_column(Integer)
    start_off: Mapped[int] = mapped_column(Integer, server_default="0")
    end_p: Mapped[int] = mapped_column(Integer)
    end_off: Mapped[int] = mapped_column(Integer, server_default="0")
    page: Mapped[int] = mapped_column(Integer)
    color: Mapped[str | None] = mapped_column(Text)
    quote: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)


class BookScan(Base):
    """Kết quả tạm bước 1 (dòng chữ từng trang, kể cả nhận chữ bản quét); xóa sau khi dựng xong sách."""

    __tablename__ = "tab_book_scan"

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    page_no: Mapped[int] = mapped_column(Integer, primary_key=True)
    data: Mapped[dict] = mapped_column(JSONB)


class BookPara(Base):
    """Một đoạn (hoặc tiêu đề) của sách, cùng số `data-i` với HTML: tìm chữ trong sách và nhảy tới đúng đoạn."""

    __tablename__ = "tab_book_para"
    __table_args__ = (Index("ix_tab_book_para_search", "search_vector", postgresql_using="gin"),)

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    i: Mapped[int] = mapped_column(Integer, primary_key=True)
    section_seq: Mapped[int] = mapped_column(Integer)
    page: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text)
    search_vector: Mapped[str | None] = mapped_column(
        TSVECTOR, Computed("to_tsvector('troly_vn', text)", persisted=True)
    )


class BookLookup(Base):
    """Giải thích một cụm từ theo sách (hoặc theo web) đã tra: dùng lại cho mọi người, khỏi gọi AI lần nữa."""

    __tablename__ = "tab_book_lookup"
    __table_args__ = (CheckConstraint("mode IN ('book', 'web')", name="mode"),)

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    term_key: Mapped[str] = mapped_column(Text, primary_key=True)
    mode: Mapped[str] = mapped_column(Text, primary_key=True)
    term: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    sources: Mapped[list | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class BookDigest(Base):
    """Bài Cốt lõi của một sách (QĐ-69): bài luận cô đọng, mỗi câu dẫn về đoạn gốc, đã soát; dùng chung mọi người."""

    __tablename__ = "tab_book_digest"
    __table_args__ = (
        CheckConstraint("status IN ('processing', 'ready', 'failed')", name="status"),
        CheckConstraint(
            "kind IN ('knowledge', 'history', 'fiction', 'biography', 'collection')", name="kind"
        ),
    )

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    status: Mapped[str] = mapped_column(Text, server_default="processing")
    kind: Mapped[str] = mapped_column(Text, server_default="knowledge")
    # Tiến độ khi đang dựng: {"stage": "notes" | "essay" | "verify", "done": n, "total": n}.
    progress: Mapped[dict | None] = mapped_column(JSONB)
    # Bài đã dựng: {"overview": [...], "parts": [...], "cards": [...]} (xem book/digest.py).
    content: Mapped[dict | None] = mapped_column(JSONB)
    # Số câu, câu khớp nguồn, câu diễn giải chung, chương đã phủ, tổng chương, phút đọc.
    stats: Mapped[dict | None] = mapped_column(JSONB)
    requested_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_user.id", ondelete="SET NULL")
    )
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class BookDigestReport(UserOwnedMixin, Base):
    """Người đọc báo một câu trong bài Cốt lõi sai, để sửa."""

    __tablename__ = "tab_book_digest_report"

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), index=True
    )
    sentence_id: Mapped[str] = mapped_column(Text)
    sentence: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
