"""Job của Kế hoạch: bản tin sáng vào phiên chat *Kế hoạch* (QĐ-75), không gọi AI."""

import logging

from sqlalchemy import select

from app.core.context import UserContext
from app.core.db import SessionLocal
from app.core.models import User
from app.modules.chat import service as chat_service
from app.modules.plan import service
from app.modules.setting import service as setting_service

log = logging.getLogger("troly.plan.jobs")

SETTING_CONVERSATION = "plan.conversation_id"
CONVERSATION_TITLE = "Kế hoạch"


def _report_conversation(session, user: UserContext) -> int:
    """Phiên riêng *Kế hoạch*; id giữ ở cài đặt, người dùng xóa phiên thì mở phiên mới."""
    current = setting_service.get_value(session, user.user_id, SETTING_CONVERSATION)
    conversation_id = chat_service.open_report_conversation(
        session, user.user_id, user.timezone, CONVERSATION_TITLE, current
    )
    if conversation_id != current:
        setting_service.update(session, user.user_id, {SETTING_CONVERSATION: conversation_id})
    return conversation_id


def send_morning_briefs() -> int:
    """Mỗi người có kế hoạch đang chạy: dựng bản tin, có gì đáng báo thì gửi (mỗi người một giao dịch).
    Trả số bản tin đã gửi."""
    sent = 0
    with SessionLocal() as session:
        user_ids = service.users_with_active_plans(session)
        for row in session.execute(
            select(User.id, User.timezone).where(User.id.in_(user_ids), User.disabled_at.is_(None))
        ).all():
            user = UserContext(user_id=row.id, timezone=row.timezone)
            try:
                text = service.morning_brief(session, user)
                if text:
                    chat_service.post_report(
                        session,
                        user.user_id,
                        _report_conversation(session, user),
                        "(Hệ thống) Bản tin kế hoạch buổi sáng, dựng từ dữ liệu kế hoạch.",
                        text,
                        model="Kế hoạch",
                    )
                    sent += 1
                session.commit()
            except Exception:
                session.rollback()
                log.exception("Không gửi được bản tin kế hoạch", extra={"user_id": user.user_id})
    return sent
