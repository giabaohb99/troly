"""Job của Chứng khoán: đọc lệnh mới của bot giả lập thành tín hiệu, báo vào chat, cho tín hiệu cũ hết hạn;
so mốc canh giá người dùng đặt với giá của cổng số liệu, mốc nào chạm thì báo vào chat (chỉ báo, không đặt lệnh)."""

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


def check_stock_alerts() -> int:
    """Lấy bảng giá của cổng một lần cho mọi người rồi so từng mốc đang canh của mỗi chủ tài khoản: cập nhật đỉnh
    của mốc bám đỉnh, mốc chạm thì báo vào phiên Chứng khoán (mỗi người một giao dịch). Không ai còn mốc thì không
    gọi cổng. Cổng hỏng hoặc chưa nối thì bỏ vòng này, không báo sai. Trả số mốc vừa chạm."""
    done = 0
    with SessionLocal() as session:
        user_ids = service.users_with_active_alerts(session)
        if not user_ids:
            return 0
        try:
            board = client.fetch_overview().get("board") or []
        except (client.StockFeedNotConnected, client.StockFeedUnavailable) as exc:
            log.warning("Chưa kiểm được mốc canh giá chứng khoán", extra={"code": exc.code})
            return 0
        owners = session.execute(
            select(User.id, User.timezone)
            .where(User.id.in_(user_ids), User.role == "owner", User.disabled_at.is_(None))
            .order_by(User.id)
        ).all()
        for owner in owners:
            result = service.check_alerts(
                session, UserContext(user_id=owner.id, timezone=owner.timezone), board
            )
            session.commit()
            done += result["triggered"]
    return done
