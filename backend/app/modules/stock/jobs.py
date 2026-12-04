"""Job của Chứng khoán: đọc lệnh mới của bot giả lập thành tín hiệu, báo vào chat, cho tín hiệu cũ hết hạn."""

import logging

from sqlalchemy import select

from app.core.context import UserContext
from app.core.db import SessionLocal
from app.core.models import User
from app.integrations.stock_feed import client
from app.modules.stock import service

log = logging.getLogger("troly.stock.jobs")


def poll_stock_signals() -> int:
    """Với mỗi chủ tài khoản: đọc `/trades` sau lệnh lớn nhất đã có rồi lưu thành tín hiệu (mỗi người một giao
    dịch: tín hiệu và tin báo cùng lưu hoặc cùng bỏ). Cổng hỏng thì dừng, lần chạy sau đọc tiếp từ chỗ cũ.
    Trả số tín hiệu mới lưu cộng số tín hiệu vừa hết hạn."""
    done = 0
    with SessionLocal() as session:
        if client.is_configured():
            owners = session.execute(
                select(User.id, User.timezone)
                .where(User.role == "owner", User.disabled_at.is_(None))
                .order_by(User.id)
            ).all()
            for owner in owners:
                try:
                    result = service.sync_signals(
                        session, UserContext(user_id=owner.id, timezone=owner.timezone)
                    )
                except (client.StockFeedNotConnected, client.StockFeedUnavailable) as exc:
                    session.rollback()
                    log.warning("Chưa đồng bộ được tín hiệu chứng khoán", extra={"code": exc.code})
                    break
                session.commit()
                done += result["saved"]
        done += service.expire_old_signals(session)
        session.commit()
    return done
