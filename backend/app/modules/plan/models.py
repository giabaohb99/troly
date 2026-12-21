from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, DateTime, ForeignKey, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UserOwnedMixin


class Plan(UserOwnedMixin, Base):
    """Kế hoạch dài hạn (QĐ-75, 21-ke-hoach.md): có mốc, mốc có việc."""

    __tablename__ = "tab_plan"
    __table_args__ = (
        CheckConstraint("char_length(title) <= 200", name="title_len"),
        CheckConstraint("goal IS NULL OR char_length(goal) <= 4000", name="goal_len"),
        CheckConstraint("status IN ('active','paused','done','archived')", name="status"),
    )

    title: Mapped[str] = mapped_column(Text)
    goal: Mapped[str | None] = mapped_column(Text)
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(Text, server_default="active")


class PlanMilestone(UserOwnedMixin, Base):
    __tablename__ = "tab_plan_milestone"
    __table_args__ = (
        CheckConstraint("char_length(title) <= 300", name="title_len"),
        CheckConstraint("note IS NULL OR char_length(note) <= 4000", name="note_len"),
        CheckConstraint("status IN ('todo','doing','done')", name="status"),
    )

    plan_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_plan.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    target_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(Text, server_default="todo")
    position: Mapped[int] = mapped_column(Integer, server_default="0")
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PlanItem(UserOwnedMixin, Base):
    """Việc của một mốc. Không đi Google Tasks (việc hằng ngày vẫn ở tab_task)."""

    __tablename__ = "tab_plan_item"
    __table_args__ = (
        CheckConstraint("char_length(title) <= 500", name="title_len"),
        CheckConstraint("note IS NULL OR char_length(note) <= 4000", name="note_len"),
        CheckConstraint("url IS NULL OR char_length(url) <= 2000", name="url_len"),
        CheckConstraint("status IN ('todo','doing','done')", name="status"),
    )

    plan_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_plan.id", ondelete="CASCADE"), index=True
    )
    milestone_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("tab_plan_milestone.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(Text)
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(Text, server_default="todo")
    position: Mapped[int] = mapped_column(Integer, server_default="0")
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
