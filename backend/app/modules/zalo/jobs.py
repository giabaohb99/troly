"""Job của Zalo: tải ảnh, video, tệp của tin về R2 (link CDN của Zalo hết hạn sau vài giờ nên tải ngay);
canh kết nối nhận tin của bridge, rớt lâu thì nhắn người dùng."""

import logging
from datetime import datetime, timedelta

from sqlalchemy import select

from app.core import clock
from app.core.db import SessionLocal
from app.core.models import User
from app.integrations.zalo_bridge import client as bridge
from app.modules.chat import service as chat_service
from app.modules.inbox import zalo as inbox_zalo
from app.modules.setting import service as setting_service
from app.modules.zalo import service

log = logging.getLogger("troly.zalo.jobs")

BATCH = 10
ALERT_AFTER = timedelta(minutes=30)
SETTING_CONVERSATION = "zalo.conversation_id"
# Lần rớt đã báo (giá trị listener_down_since của bridge); giữ trong bộ nhớ worker, worker khởi động lại thì có
# thể báo lại một lần.
_alerted_since: str | None = None


def fetch_media_due() -> int:
    done = 0
    with SessionLocal() as session:
        for m in inbox_zalo.pending_media(session, BATCH):
            inbox_zalo.fetch_media_for(session, m, bridge.fetch_media)
            session.commit()
            done += 1
    return done


def _post(text: str, down_at: datetime | None = None) -> None:
    """Nhắn vào phiên *Zalo* của chủ tài khoản; `{luc}` trong `text` thay bằng giờ rớt theo múi giờ người dùng."""
    with SessionLocal() as session:
        user_id = service._owner(session).user_id
        tz = session.scalar(select(User.timezone).where(User.id == user_id)) or "Asia/Ho_Chi_Minh"
        if down_at is not None:
            text = text.replace("{luc}", f"{clock.to_local(down_at, tz):%H:%M %d/%m}")
        current = setting_service.get_value(session, user_id, SETTING_CONVERSATION)
        conversation_id = chat_service.open_report_conversation(session, user_id, tz, "Zalo", current)
        if conversation_id != current:
            setting_service.update(session, user_id, {SETTING_CONVERSATION: conversation_id})
        chat_service.post_report(
            session, user_id, conversation_id, "(Hệ thống) Theo dõi kết nối Zalo trên máy chủ.", text, model="Zalo"
        )
        session.commit()


def watch_listener() -> int:
    """Bridge đăng nhập mà kết nối nhận tin rớt quá 30 phút thì nhắn một lần; nối lại được thì báo đã ổn.
    Bridge tắt hoặc chưa đăng nhập thì bỏ qua (màn Cài đặt Zalo đã hiện trạng thái). Trả số tin đã nhắn."""
    global _alerted_since
    try:
        data = bridge.health()
    except bridge.ZaloError:
        return 0
    if data.get("login_state") != "logged_in":
        _alerted_since = None
        return 0
    since = data.get("listener_down_since")
    if data.get("listener") or not since:
        if _alerted_since is None:
            return 0
        _alerted_since = None
        _post("Zalo trên máy chủ đã nối lại, tin Zalo về đầy đủ như bình thường.")
        return 1
    if since == _alerted_since:
        return 0
    down_at = datetime.fromisoformat(since.replace("Z", "+00:00"))
    if clock.now() - down_at < ALERT_AFTER:
        return 0
    _post(
        "Zalo trên máy chủ mất kết nối nhận tin từ {luc}. Máy chủ đang tự nối lại; trong lúc chờ, tin Zalo chỉ vào "
        "hộp tin qua thông báo trên điện thoại (không có ảnh, tệp đầy đủ). Nếu một tiếng nữa vẫn chưa ổn, vào "
        "**Cài đặt**, mục **Zalo** xem trạng thái; có thể phải quét lại mã QR.",
        down_at,
    )
    _alerted_since = since
    return 1
