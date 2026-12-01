"""Kho sách (QĐ-65): sách PDF của từng người, chữ từng trang để tìm và hỏi đáp, ghi chú và highlight."""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Computed,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UserOwnedMixin

SOURCES = ("upload", "chat", "gutenberg", "archive")
STATUSES = ("processing", "ready", "failed")
KINDS = ("bookmark", "highlight", "note")
COLORS = ("yellow", "green", "blue", "pink", "purple")


class Book(UserOwnedMixin, Base):
    __tablename__ = "tab_book"
    __table_args__ = (
        CheckConstraint(f"source IN {SOURCES}", name="source"),
        CheckConstraint(f"status IN {STATUSES}", name="status"),
        Index(
            "ix_tab_book_live",
            "user_id",
            text("updated_at DESC"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    file_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("tab_file.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(Text)
    author: Mapped[str | None] = mapped_column(Text)
    genre: Mapped[str | None] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(Text)
    # Chữ thường bỏ dấu của tên, tác giả, thể loại: tìm không cần gõ dấu.
    search_key: Mapped[str] = mapped_column(Text, server_default="")
    source: Mapped[str] = mapped_column(Text, server_default="upload")
    source_url: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="processing")
    page_count: Mapped[int | None] = mapped_column(Integer)
    text_pages: Mapped[int] = mapped_column(Integer, server_default="0")
    outline: Mapped[list | None] = mapped_column(JSONB)
    summary: Mapped[str | None] = mapped_column(Text)
    # Người dùng đã tự sửa tên, tác giả, thể loại thì trợ lý không ghi đè gợi ý nữa.
    meta_edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_page: Mapped[int] = mapped_column(Integer, server_default="1")
    last_offset: Mapped[float] = mapped_column(Float, server_default="0")
    last_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BookPage(Base):
    __tablename__ = "tab_book_page"
    __table_args__ = (Index("ix_tab_book_page_search", "search_vector", postgresql_using="gin"),)

    book_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"), primary_key=True
    )
    page_no: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_user.id", ondelete="CASCADE"), index=True
    )
    content: Mapped[str] = mapped_column(Text)
    search_vector: Mapped[str | None] = mapped_column(
        TSVECTOR, Computed("to_tsvector('troly_vn', content)", persisted=True)
    )


class BookAnnotation(UserOwnedMixin, Base):
    __tablename__ = "tab_book_annotation"
    __table_args__ = (
        CheckConstraint(f"kind IN {KINDS}", name="kind"),
        CheckConstraint(f"color IS NULL OR color IN {COLORS}", name="color"),
        CheckConstraint("page_no > 0", name="page_positive"),
        Index("ix_tab_book_annotation_book", "book_id", "page_no"),
    )

    book_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("tab_book.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    page_no: Mapped[int] = mapped_column(Integer)
    color: Mapped[str | None] = mapped_column(Text)
    quote: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    # Ô chữ được tô trên trang, tỉ lệ 0..1 theo khổ trang: [[x, y, rộng, cao], ...]; dùng chung mọi cỡ màn.
    rects: Mapped[list | None] = mapped_column(JSONB)
