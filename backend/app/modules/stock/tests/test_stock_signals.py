"""Đồng bộ tín hiệu từ cổng số liệu và tin báo vào chat: lần đầu không báo, lần sau báo đúng bot, không trùng."""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.core.context import UserContext
from app.core.errors import ValidationError
from app.core.models import User
from app.integrations.stock_feed import client
from app.modules.chat import service as chat_service
from app.modules.chat.models import Message
from app.modules.notice import service as notice_service
from app.modules.setting import service as setting_service
from app.modules.stock import jobs, service
from app.modules.stock.models import StockSignal
from app.modules.stock.tests.feed_fake import NOW, feed_trade

OLD = NOW.timestamp() - 3 * 3600  # lệnh đã khớp từ 3 giờ trước


def _signals(db, user) -> list[StockSignal]:
    return list(
        db.scalars(
            select(StockSignal).where(StockSignal.user_id == user.user_id).order_by(StockSignal.feed_trade_id)
        )
    )


def _reports(db, user) -> list[Message]:
    """Tin trợ lý hiện trong mọi phiên của người dùng, cũ trước."""
    return list(
        db.scalars(
            select(Message)
            .where(Message.user_id == user.user_id, Message.role == "assistant", Message.hidden.is_(False))
            .order_by(Message.id)
        )
    )


def _seed_history(feed):
    feed["trades"] = [
        feed_trade(1, "bat-day", ts=OLD, symbol="BID", shares=None, price=None, amount=2984470.0),
        feed_trade(2, "theo-da", ts=OLD),
        feed_trade(3, "chuyen-gia", ts=OLD),
    ]


def test_first_sync_imports_old_trades_as_expired_without_notice(db, user, feed, frozen_clock):
    _seed_history(feed)
    assert service.sync_signals(db, user) == {"saved": 3, "notified": 0}
    rows = _signals(db, user)
    assert [(s.feed_trade_id, s.status) for s in rows] == [(1, "expired"), (2, "expired"), (3, "expired")]
    old = rows[0]
    assert (old.bot_id, old.bot_name, old.symbol, old.side) == ("bat-day", "Bắt đáy", "BID", "buy")
    assert (old.shares, old.price_vnd, old.amount_vnd) == (None, None, 2984470)
    assert old.traded_at == NOW - timedelta(hours=3) and old.sellable_at == NOW + timedelta(days=2)
    assert _reports(db, user) == []
    assert chat_service.list_conversations(db, user, None, 10)["items"] == []
    assert dict(feed["calls"][0].url.params) == {"after_id": "0", "limit": "100"}


def test_later_trades_are_new_and_only_listed_bots_are_reported(db, user, feed, frozen_clock):
    _seed_history(feed)
    service.sync_signals(db, user)
    feed["calls"].clear()
    cursor = notice_service.list_notices(db, user.user_id, None)["cursor"]
    feed["trades"] += [feed_trade(4, "theo-da", symbol="FPT"), feed_trade(5, "chuyen-gia")]

    assert service.sync_signals(db, user) == {"saved": 2, "notified": 1}
    assert dict(feed["calls"][0].url.params)["after_id"] == "3"  # đọc tiếp sau lệnh lớn nhất đã có
    theo_da, chuyen_gia = _signals(db, user)[3:]
    assert (theo_da.status, chuyen_gia.status) == ("new", "new")  # bot khác vẫn lưu, chỉ không báo
    assert (chuyen_gia.shares, chuyen_gia.price_vnd, chuyen_gia.amount_vnd) == (19, 156981, 2987113)

    [report] = _reports(db, user)
    assert report.notify_done is True and report.model == "Bot chứng khoán giả lập"
    assert report.text.split("\n\n") == [
        "Bot Chuyên gia (giả lập) vừa MUA 19 cổ phiếu FRT giá 156.981 đ, hết 2.987.113 đ.",
        "Lý do của bot: điểm cơ bản 0.51, vượt đỉnh 20 phiên. lô lẻ, 30% tài sản",
        "Mốc bán của bot: cắt lỗ ở 145.992 đ (-7%); bắt đầu bám đỉnh từ 169.539 đ (+8%), rơi 7% từ đỉnh thì "
        "bán; chốt nửa ở 180.528 đ (+15%); giữ tối đa 30 ngày. Hàng về (T+2) lúc 10:00 ngày 06/12/2026.",
        "Đây là lệnh của bot giả lập, không phải lời khuyên. Đại ca tự quyết có làm theo hay không.",
    ]
    choices, open_screen = report.actions
    sid = chuyen_gia.id
    assert choices["type"] == "choices" and choices["id"] == "a1"
    assert choices["options"] == [
        {"label": "Đã làm theo", "value": f"Tôi đã làm theo tín hiệu chứng khoán số {sid} (mua FRT)"},
        {"label": "Bỏ qua", "value": f"Bỏ qua tín hiệu chứng khoán số {sid} (mua FRT)"},
        {
            "label": "Hỏi thêm về FRT",
            "value": f"Cho tôi xem số liệu về mã FRT (tín hiệu chứng khoán số {sid} (mua FRT))",
        },
    ]
    assert open_screen == {
        "id": "a2",
        "type": "open_screen",
        "label": "Mở FRT",
        "screen": "stock_symbol",
        "params": {"symbol": "FRT"},
    }

    # Tin nằm trong phiên riêng tên Chứng khoán, kèm ghi chú ẩn có số tín hiệu cho AI.
    [conv] = chat_service.list_conversations(db, user, None, 10)["items"]
    assert (conv["title"], conv["title_source"], conv["id"]) == (
        "Chứng khoán",
        "user",
        report.conversation_id,
    )
    assert setting_service.get_value(db, user.user_id, "stock.conversation_id") == conv["id"]
    hidden = db.scalar(select(Message).where(Message.turn_id == report.turn_id, Message.role == "user"))
    assert hidden.hidden is True and f"signal_id={sid}" in hidden.text
    # Điện thoại nhận thông báo Trợ lý đã trả lời, mở đúng phiên.
    notices = notice_service.list_notices(db, user.user_id, cursor)["items"]
    [notice] = [n for n in notices if n["kind"] == "chat_done"]
    assert notice["conversation_id"] == conv["id"] and notice["body"].startswith("Bot Chuyên gia (giả lập)")


def test_sync_again_does_not_duplicate_or_report_twice(db, user, feed, frozen_clock):
    _seed_history(feed)
    service.sync_signals(db, user)
    feed["trades"].append(feed_trade(4, "chuyen-gia"))
    assert service.sync_signals(db, user) == {"saved": 1, "notified": 1}
    assert service.sync_signals(db, user) == {"saved": 0, "notified": 0}
    feed["ignore_cursor"] = True  # cổng trả lại cả lệnh đã có: khóa duy nhất chặn dòng trùng
    assert service.sync_signals(db, user) == {"saved": 0, "notified": 0}
    assert len(_signals(db, user)) == 4 and len(_reports(db, user)) == 1


def test_second_report_reuses_stock_conversation_and_new_one_after_delete(db, user, feed, frozen_clock):
    _seed_history(feed)
    service.sync_signals(db, user)
    feed["trades"].append(feed_trade(4, "chuyen-gia"))
    service.sync_signals(db, user)
    feed["trades"].append(feed_trade(5, "chuyen-gia", symbol="FPT"))
    service.sync_signals(db, user)
    first, second = _reports(db, user)
    assert first.conversation_id == second.conversation_id
    assert len(chat_service.list_conversations(db, user, None, 10)["items"]) == 1

    chat_service.delete_conversation(db, user, first.conversation_id)
    feed["trades"].append(feed_trade(6, "chuyen-gia"))
    service.sync_signals(db, user)
    [conv] = chat_service.list_conversations(db, user, None, 10)["items"]
    assert conv["id"] != first.conversation_id and conv["title"] == "Chứng khoán"


def test_notify_bots_setting_controls_who_is_reported(db, user, feed, frozen_clock):
    _seed_history(feed)
    service.sync_signals(db, user)
    setting_service.update(db, user.user_id, {"stock.notify_bots": ["theo-da", "claude"]})
    feed["trades"] += [feed_trade(4, "chuyen-gia"), feed_trade(5, "theo-da"), feed_trade(6, "claude")]
    assert service.sync_signals(db, user) == {"saved": 3, "notified": 2}
    assert [r.text.split(" (giả lập)")[0] for r in _reports(db, user)] == ["Bot Theo đà", "Bot Claude"]

    setting_service.update(db, user.user_id, {"stock.notify_bots": []})
    feed["trades"].append(feed_trade(7, "theo-da"))
    assert service.sync_signals(db, user) == {"saved": 1, "notified": 0}
    assert setting_service.defaults()["stock.notify_bots"] == ["chuyen-gia"]
    for bad in (["Chuyên gia"], "chuyen-gia", ["a"] * 11, [1]):
        with pytest.raises(ValidationError):
            setting_service.update(db, user.user_id, {"stock.notify_bots": bad})
    with pytest.raises(ValidationError):
        setting_service.update(db, user.user_id, {"stock.conversation_id": 0})


def test_first_sync_still_reports_a_trade_that_just_happened(db, user, feed, frozen_clock):
    """Cổng chưa có lệnh nào lúc bật tính năng: lệnh đầu tiên của bot vẫn là tín hiệu mới."""
    assert service.sync_signals(db, user) == {"saved": 0, "notified": 0}
    feed["trades"] = [feed_trade(1, "chuyen-gia", ts=NOW.timestamp() - 60)]
    assert service.sync_signals(db, user) == {"saved": 1, "notified": 1}
    assert _signals(db, user)[0].status == "new"


def test_sell_signal_reports_bot_profit_and_real_holding(db, user, feed, frozen_clock):
    _seed_history(feed)
    service.sync_signals(db, user)
    service.create_trade(db, user, {"symbol": "FRT", "side": "buy", "shares": 10, "price_vnd": 157000})
    feed["trades"] += [
        feed_trade(4, side="sell", price=170000.0, amount=3221925.0, pnl=234812.4, sellable_at=None,
                   reason="lãi 15%, chốt nửa"),
        feed_trade(5, side="sell", symbol="FPT", shares=10, price=120000.0, amount=1197000.0, pnl=-53000.0,
                   sellable_at=None, reason="chạm cắt lỗ -7%"),
    ]  # fmt: skip
    service.sync_signals(db, user)
    win, loss = _reports(db, user)
    assert win.text.split("\n\n") == [
        "Bot Chuyên gia (giả lập) vừa BÁN 19 cổ phiếu FRT giá 170.000 đ, thu 3.221.925 đ, lãi 234.812 đ.",
        "Lý do bán của bot: lãi 15%, chốt nửa",
        "Sổ thật của đại ca đang giữ 10 cổ phiếu FRT.",
        "Đây là lệnh của bot giả lập, không phải lời khuyên. Đại ca tự quyết có làm theo hay không.",
    ]
    assert "thu 1.197.000 đ, lỗ 53.000 đ." in loss.text and "Sổ thật" not in loss.text
    assert win.actions[0]["options"][0]["value"].endswith("(bán FRT)")
    sold = _signals(db, user)[3]
    assert (sold.pnl_vnd, sold.sellable_at) == (234812, None)
    assert service.serialize_signal(sold)["levels"] is None


def test_report_wording_stays_neutral(db, user, feed, frozen_clock):
    service.sync_signals(db, user)
    feed["trades"] = [feed_trade(1), feed_trade(2, side="sell", pnl=1000.0, sellable_at=None)]
    service.sync_signals(db, user)
    for report in _reports(db, user):
        lowered = report.text.lower()
        assert "giả lập" in lowered and "không phải lời khuyên" in lowered
        own_words = lowered.split("lý do")[0] + lowered.rsplit("\n\n", 1)[-1]
        for banned in ("nên mua", "nên bán", "khuyến nghị"):
            assert banned not in own_words


def test_trade_without_price_has_short_report(db, user, feed, frozen_clock):
    service.sync_signals(db, user)
    feed["trades"] = [feed_trade(1, shares=None, price=None)]
    service.sync_signals(db, user)
    [report] = _reports(db, user)
    assert report.text.startswith("Bot Chuyên gia (giả lập) vừa MUA FRT, hết 2.987.113 đ.")
    assert "cắt lỗ ở -7%" in report.text and "chốt nửa ở +15%" in report.text


def test_malformed_and_stale_trades(db, user, feed, frozen_clock):
    _seed_history(feed)
    service.sync_signals(db, user)
    feed["trades"] += [
        {"id": 4, "ts": NOW.timestamp(), "bot_id": "chuyen-gia", "side": "hold", "symbol": "FRT"},
        feed_trade(5, ts=NOW.timestamp() - 6 * 86400),  # worker nghỉ lâu: lệnh đã quá 5 ngày
    ]
    assert service.sync_signals(db, user) == {"saved": 1, "notified": 0}
    assert _signals(db, user)[-1].status == "expired" and _reports(db, user) == []


def test_sync_reads_all_pages(db, user, feed, frozen_clock):
    feed["trades"] = [feed_trade(i, "theo-da", ts=OLD) for i in range(1, 231)]
    assert service.sync_signals(db, user) == {"saved": 230, "notified": 0}
    assert [dict(c.url.params)["after_id"] for c in feed["calls"]] == ["0", "100", "200"]


def test_feed_down_raises_and_keeps_cursor(db, user, feed, frozen_clock):
    _seed_history(feed)
    service.sync_signals(db, user)
    feed["status"] = 503
    try:
        service.sync_signals(db, user)
    except client.StockFeedUnavailable as exc:
        assert "không trả lời" in exc.message
    else:
        raise AssertionError("cổng hỏng phải báo lỗi")
    assert len(_signals(db, user)) == 3


def test_expire_old_signals_after_five_days(db, user, feed, frozen_clock):
    service.sync_signals(db, user)
    feed["trades"] = [feed_trade(1), feed_trade(2, "theo-da")]
    service.sync_signals(db, user)
    fresh, aging = _signals(db, user)
    aging.traded_at = NOW - timedelta(days=5, minutes=1)
    fresh.traded_at = NOW - timedelta(days=4, hours=23)
    db.flush()
    assert service.expire_old_signals(db) == 1
    db.refresh(fresh)
    db.refresh(aging)
    assert (fresh.status, aging.status) == ("new", "expired")
    # Tín hiệu đã quyết thì không đụng.
    service.skip_signal(db, user, fresh.id)
    fresh.traded_at = NOW - timedelta(days=30)
    db.flush()
    assert service.expire_old_signals(db) == 0


def test_job_syncs_every_owner_but_not_members(db, user, feed, frozen_clock):
    """Máy có hai tài khoản chủ: mỗi lệnh của bot thành một tín hiệu và một tin chat cho từng người, sổ riêng."""
    tz = "Asia/Ho_Chi_Minh"
    owner2 = User(name="Chủ hai", username="chuhai", password_hash="!", timezone=tz, role="owner")
    locked = User(
        name="Chủ cũ", username="chucu", password_hash="!", timezone=tz, role="owner", disabled_at=NOW
    )
    member = User(name="Mẹ", username="methu", password_hash="!", timezone=tz, role="member")
    db.add_all([owner2, locked, member])
    db.flush()
    feed["trades"] = [feed_trade(1, ts=OLD), feed_trade(2, "theo-da", ts=OLD)]
    assert jobs.poll_stock_signals() == 4  # hai lệnh cũ cho mỗi chủ tài khoản đang dùng
    owners = set(db.scalars(select(StockSignal.user_id)))
    assert owners == {user.user_id, owner2.id}  # người nhà và tài khoản đã khóa không có tín hiệu
    assert {s.status for s in _signals(db, user)} == {"expired"}

    feed["trades"].append(feed_trade(3))
    assert jobs.poll_stock_signals() == 2
    mine, theirs = _reports(db, user), _reports(db, UserContext(user_id=owner2.id, timezone=tz))
    assert len(mine) == 1 and len(theirs) == 1
    assert mine[0].conversation_id != theirs[0].conversation_id  # mỗi người một phiên Chứng khoán
    for other in (member, locked):
        assert db.scalar(select(Message).where(Message.user_id == other.id)) is None

    # Quyết định của người này không đụng tín hiệu của người kia.
    service.skip_signal(db, user, _signals(db, user)[-1].id)
    theirs_signal = db.scalar(
        select(StockSignal).where(StockSignal.user_id == owner2.id, StockSignal.feed_trade_id == 3)
    )
    assert theirs_signal.status == "new"

    theirs_signal.traded_at = NOW - timedelta(days=6)
    db.flush()
    assert jobs.poll_stock_signals() == 1  # chỉ còn việc cho tín hiệu cũ hết hạn
    db.refresh(theirs_signal)
    assert theirs_signal.status == "expired"


def test_job_survives_feed_down_and_missing_url(db, user, feed, frozen_clock, monkeypatch):
    feed["status"] = 500
    assert jobs.poll_stock_signals() == 0
    monkeypatch.setenv("STOCK_FEED_URL", "")
    from app.core.config import get_settings

    get_settings.cache_clear()
    feed["calls"].clear()
    assert jobs.poll_stock_signals() == 0 and feed["calls"] == []


def test_job_is_registered_behind_feature_flag(monkeypatch):
    from datetime import timedelta as td

    from app.core.config import get_settings
    from app.core.scheduler import Every
    from worker.jobs import build_jobs

    job = next(j for j in build_jobs() if j.name == "poll_stock_signals")
    assert job.lock_id == 7401 and job.schedule == Every(td(minutes=2))
    alert_job = next(j for j in build_jobs() if j.name == "check_stock_alerts")
    assert alert_job.lock_id == 7402 and alert_job.schedule == Every(td(minutes=2))
    assert len({j.lock_id for j in build_jobs()}) == len(build_jobs())  # số khóa không trùng job khác

    monkeypatch.setenv("FEATURE_STOCK", "false")
    get_settings.cache_clear()
    try:
        assert not {"poll_stock_signals", "check_stock_alerts"} & {j.name for j in build_jobs()}
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
