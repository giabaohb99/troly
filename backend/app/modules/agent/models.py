from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Integer, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UserOwnedMixin


class Agent(UserOwnedMixin, Base):
    """Agent con (QĐ-76): nhiệm vụ đã duyệt, chạy theo lịch ở trợ lý (công cụ app) hoặc Claude trên VPS; kết quả
    báo vào đoạn chat riêng của agent."""

    __tablename__ = "tab_agent"
    __table_args__ = (
        CheckConstraint("char_length(name) <= 80", name="name_len"),
        CheckConstraint("char_length(instructions) <= 4000", name="instructions_len"),
        CheckConstraint("executor IN ('tro_ly','vps')", name="executor"),
        CheckConstraint("schedule_kind IN ('manual','daily','interval')", name="schedule_kind"),
        CheckConstraint("status IN ('active','paused')", name="status"),
    )

    name: Mapped[str] = mapped_column(Text)
    instructions: Mapped[str] = mapped_column(Text)
    executor: Mapped[str] = mapped_column(Text)
    schedule_kind: Mapped[str] = mapped_column(Text, server_default="manual")
    at_time: Mapped[str | None] = mapped_column(Text)  # HH:MM giờ của người dùng, lịch daily
    weekdays: Mapped[list] = mapped_column(JSONB, server_default="[]")  # 0 = thứ Hai; rỗng là mọi ngày
    every_hours: Mapped[int | None] = mapped_column(Integer)  # lịch interval
    status: Mapped[str] = mapped_column(Text, server_default="active")
    conversation_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_conversation.id", ondelete="SET NULL")
    )
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_status: Mapped[str | None] = mapped_column(Text)  # running | done | failed
    last_summary: Mapped[str | None] = mapped_column(Text)
    last_job_id: Mapped[int | None] = mapped_column(BigInteger)  # việc Claude trên VPS của lượt gần nhất
    run_count: Mapped[int] = mapped_column(Integer, server_default="0")
