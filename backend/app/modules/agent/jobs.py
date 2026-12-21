"""Job của agent con (QĐ-76): mỗi phút xét agent tới giờ, mỗi agent một giao dịch."""

import logging

from sqlalchemy import select

from app.core import clock
from app.core.context import UserContext
from app.core.db import SessionLocal
from app.core.models import User
from app.modules.agent import service

log = logging.getLogger("troly.agent.jobs")


def _user(session, user_id: int) -> UserContext | None:
    row = session.execute(
        select(User.id, User.timezone, User.role).where(User.id == user_id, User.disabled_at.is_(None))
    ).first()
    return UserContext(user_id=row.id, timezone=row.timezone, role=row.role) if row else None


def run_due_agents() -> int:
    """Chạy các agent tới giờ. Agent VPS chỉ xếp việc (trình chạy trên VPS làm); agent trợ lý chạy lượt chat ngay.
    Trả số agent đã chạy."""
    ran = 0
    with SessionLocal() as session:
        due = service.due_agent_ids(session, clock.now())
    for user_id, agent_id in due:
        with SessionLocal() as session:
            try:
                user = _user(session, user_id)
                if user is None:
                    continue
                task = service.start_run(session, user, agent_id)
                session.commit()
                if task is not None:
                    status, summary = service.run_assistant_turn(session, user, task)
                    service.finish_run(session, user_id, agent_id, status, summary)
                    session.commit()
                ran += 1
            except Exception:
                session.rollback()
                log.exception("Agent chạy lỗi", extra={"agent_id": agent_id})
                try:
                    service.finish_run(session, user_id, agent_id, "failed", "Lỗi hệ thống khi chạy agent.")
                    session.commit()
                except Exception:
                    session.rollback()
    return ran
