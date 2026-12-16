"""Mốc canh giá (dừng lỗ, chốt lời, bám đỉnh): luật đặt mốc, đánh giá theo giá của cổng, tin báo, API, công cụ AI.

Trợ lý chỉ báo khi giá chạm mốc, không tự bán, không khuyên mức giá.
"""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.ai.schemas import AiError, ToolContext
from app.core.context import UserContext
from app.core.errors import NotFoundError, ValidationError
from app.core.models import User
from app.integrations.stock_feed import client
from app.modules.chat import service as chat_service
from app.modules.chat.models import Message
from app.modules.stock import jobs, service, tools
from app.modules.stock.models import StockAlert, StockSignal
from app.modules.stock.tests.feed_fake import GUARD, NOW, feed_trade, set_price

BASE = "/api/v1/stock"
SPECS = {spec.name: spec for spec in tools.TOOLS}
NOTICE_END = "Trợ lý chỉ báo, không đặt lệnh."
ALERT_KEYS = {
    "id", "symbol", "kind", "price_vnd", "start_price_vnd", "trail_pct", "peak_price_vnd", "trigger_price_vnd",
    "status", "triggered_at", "triggered_price_vnd", "signal_id", "note", "created_at",
}  # fmt: skip


def _alert(db, user, kind="stop_loss", symbol="FPT", **data) -> dict:
    return service.create_alert(db, user, {"symbol": symbol, "kind": kind, **data})


def _row(db, alert_id: int) -> StockAlert:
    row = db.get(StockAlert, alert_id)
    db.refresh(row)
    return row


def _buy(db, user, symbol="FPT", shares=100, price=120000):
    return service.create_trade(
        db, user, {"symbol": symbol, "side": "buy", "shares": shares, "price_vnd": price}
    )


def _check(db, user, feed) -> dict:
    return service.check_alerts(db, user, client.fetch_overview()["board"])


def _reports(db, user) -> list[Message]:
    return list(
        db.scalars(
            select(Message)
            .where(Message.user_id == user.user_id, Message.role == "assistant", Message.hidden.is_(False))
            .order_by(Message.id)
        )
    )


def _signal(db, user, **over) -> StockSignal:
    values = {
        "user_id": user.user_id,
        "feed_trade_id": 5,
        "bot_id": "chuyen-gia",
        "bot_name": "Chuyên gia",
        "symbol": "FRT",
        "side": "buy",
        "shares": 19,
        "price_vnd": 156981,
        "amount_vnd": 2987113,
        "reason": "điểm cơ bản 0.51",
        "traded_at": NOW - timedelta(minutes=1),
        "sellable_at": NOW + timedelta(days=2),
        "guard": GUARD,
        "status": "new",
    }
    values.update(over)
    signal = StockSignal(**values)
    db.add(signal)
    db.flush()
    return signal


def _run(db, user, name, **data):
    spec = SPECS[name]
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=NOW)
    return spec.run(ctx, spec.input_model.model_validate(data))


def _data(resp, status=200):
    assert resp.status_code == status, resp.text
    return resp.json()["data"]


# ---------- Luật đặt mốc ----------


def test_create_three_kinds_and_serialize(db, user, feed):
    stop = _alert(db, user, price_vnd=118000, note=" dưới MA50 ")
    take = _alert(db, user, "take_profit", price_vnd=140000)
    trail = _alert(db, user, "trailing", start_price_vnd=130000, trail_pct=8)
    assert set(stop) == ALERT_KEYS
    assert (stop["symbol"], stop["kind"], stop["price_vnd"], stop["trigger_price_vnd"]) == (
        "FPT",
        "stop_loss",
        118000,
        118000,
    )
    assert (stop["status"], stop["note"], stop["signal_id"], stop["triggered_at"]) == (
        "active",
        "dưới MA50",
        None,
        None,
    )
    assert stop["created_at"] is not None and stop["peak_price_vnd"] is None
    assert (take["price_vnd"], take["trigger_price_vnd"]) == (140000, 140000)
    # Bám đỉnh: đỉnh tính từ giá lúc đặt mốc (125.000), chưa tới giá bắt đầu bám nên chưa có mức báo.
    assert (trail["start_price_vnd"], trail["trail_pct"], trail["peak_price_vnd"]) == (130000, 8.0, 125000)
    assert trail["price_vnd"] is None and trail["trigger_price_vnd"] is None
    assert service.count_active_alerts(db, user.user_id) == 3
    # Xếp trong một mã: dừng lỗ, chốt lời, bám đỉnh.
    by_symbol = service.active_alerts_by_symbol(db, user.user_id)
    assert [a["kind"] for a in by_symbol["FPT"]] == ["stop_loss", "take_profit", "trailing"]


def test_new_alert_replaces_active_one_of_same_kind(db, user, feed):
    old = _alert(db, user, price_vnd=118000)
    other_kind = _alert(db, user, "take_profit", price_vnd=140000)
    other_symbol = _alert(db, user, symbol="ACB", price_vnd=19000)
    new = _alert(db, user, price_vnd=119500)
    assert _row(db, old["id"]).status == "cancelled"  # mốc cũ giữ lại ở trạng thái đã hủy
    active = {a["id"] for a in service.list_alerts(db, user)}
    assert active == {new["id"], other_kind["id"], other_symbol["id"]}
    assert [a["id"] for a in service.list_alerts(db, user, "cancelled")] == [old["id"]]
    assert len(service.list_alerts(db, user, "all")) == 4
    assert [a["id"] for a in service.list_alerts(db, user, symbol="acb")] == [other_symbol["id"]]


@pytest.mark.parametrize(
    ("data", "field"),
    [
        ({"kind": "stop_loss"}, "price_vnd"),
        ({"kind": "stop_loss", "price_vnd": 0}, "price_vnd"),
        ({"kind": "take_profit", "price_vnd": -5}, "price_vnd"),
        ({"kind": "take_profit", "price_vnd": 120000.5}, "price_vnd"),
        ({"kind": "trailing", "trail_pct": 8}, "start_price_vnd"),
        ({"kind": "trailing", "start_price_vnd": 130000}, "trail_pct"),
        ({"kind": "trailing", "start_price_vnd": 130000, "trail_pct": 0.5}, "trail_pct"),
        ({"kind": "trailing", "start_price_vnd": 130000, "trail_pct": 51}, "trail_pct"),
        ({"kind": "limit", "price_vnd": 120000}, "kind"),
        ({"kind": "stop_loss", "price_vnd": 120000, "symbol": "mã quá dài luôn"}, "symbol"),
        ({"kind": "stop_loss", "price_vnd": 120000, "note": "x" * 501}, "note"),
    ],
)
def test_create_alert_rejects_bad_input(db, user, feed, data, field):
    with pytest.raises(ValidationError) as err:
        service.create_alert(db, user, {"symbol": "FPT", **data})
    assert field in err.value.fields
    assert service.count_active_alerts(db, user.user_id) == 0


def test_symbol_must_be_in_feed_basket_but_need_not_be_held(db, user, feed):
    with pytest.raises(ValidationError) as err:
        _alert(db, user, symbol="XYZ", price_vnd=10000)
    assert "Mã XYZ không thuộc rổ cổ phiếu" in err.value.message and "không có giá để canh" in err.value.message
    assert service.held_shares(db, user.user_id) == {}
    assert _alert(db, user, symbol="ACB", price_vnd=19000)["status"] == "active"  # canh giá mã chưa giữ

    feed["status"] = 500
    client.clear_cache()
    with pytest.raises(client.StockFeedUnavailable):  # không kiểm được mã thì chưa đặt
        _alert(db, user, price_vnd=118000)
    assert service.count_active_alerts(db, user.user_id) == 1


def test_selling_everything_cancels_alerts_of_that_symbol(db, user, feed, frozen_clock):
    _buy(db, user)
    _buy(db, user, "ACB", 1000, 20000)
    fpt = [
        _alert(db, user, price_vnd=118000),
        _alert(db, user, "trailing", start_price_vnd=130000, trail_pct=8),
    ]
    acb = _alert(db, user, symbol="ACB", price_vnd=19000)
    service.create_trade(db, user, {"symbol": "FPT", "side": "sell", "shares": 40, "price_vnd": 126000})
    assert service.count_active_alerts(db, user.user_id) == 3  # bán một phần thì mốc còn nguyên
    service.create_trade(db, user, {"symbol": "FPT", "side": "sell", "shares": 60, "price_vnd": 126000})
    assert [_row(db, a["id"]).status for a in fpt] == ["cancelled", "cancelled"]
    assert _row(db, acb["id"]).status == "active"


def test_delete_alert_removes_row(db, user, feed):
    alert = _alert(db, user, price_vnd=118000)
    assert service.delete_alert(db, user, alert["id"]) == alert["id"]
    assert service.list_alerts(db, user, "all") == []
    with pytest.raises(NotFoundError):
        service.delete_alert(db, user, alert["id"])
    other = UserContext(user_id=user.user_id + 999, timezone="Asia/Ho_Chi_Minh")
    mine = _alert(db, user, price_vnd=118000)
    with pytest.raises(NotFoundError):  # mốc của người khác coi như không có
        service.delete_alert(db, other, mine["id"])


# ---------- Làm theo tín hiệu thì đặt mốc theo luật của bot ----------


def test_follow_creates_alerts_on_users_fill_price(db, user, feed, frozen_clock):
    old_stop = _alert(db, user, symbol="FRT", price_vnd=150000)
    signal = _signal(db, user)
    out = service.follow_signal(db, user, signal.id, {"shares": 10, "price_vnd": 157000})
    stop, take, trail = out["alerts"]
    # Tính trên giá khớp thật 157.000 (không phải giá 156.981 của bot), làm tròn đồng.
    assert (stop["kind"], stop["price_vnd"]) == ("stop_loss", 146010)  # -7%
    assert (take["kind"], take["price_vnd"]) == ("take_profit", 180550)  # +15%
    assert (trail["kind"], trail["start_price_vnd"], trail["trail_pct"]) == (
        "trailing",
        169560,
        7.0,
    )  # +8%, 7%
    assert trail["peak_price_vnd"] is None and trail["trigger_price_vnd"] is None  # job điền đỉnh
    assert {a["signal_id"] for a in out["alerts"]} == {signal.id} and {
        a["status"] for a in out["alerts"]
    } == {"active"}
    assert _row(db, old_stop["id"]).status == "cancelled"  # thay mốc dừng lỗ đang có của mã
    assert service.count_active_alerts(db, user.user_id) == 3


def test_follow_without_alerts(db, user, feed, frozen_clock):
    off = service.follow_signal(
        db, user, _signal(db, user).id, {"shares": 10, "price_vnd": 157000, "create_alerts": False}
    )
    assert off["alerts"] == [] and off["signal"]["status"] == "followed"
    no_guard = _signal(db, user, feed_trade_id=6, guard=None)
    assert service.follow_signal(db, user, no_guard.id, {"shares": 5, "price_vnd": 157000})["alerts"] == []
    sell = _signal(db, user, feed_trade_id=7, side="sell", sellable_at=None, pnl_vnd=1000)
    assert service.follow_signal(db, user, sell.id, {"shares": 5, "price_vnd": 160000})["alerts"] == []
    # Luật của bot thiếu phần trăm hoặc mức rơi ngoài 1 tới 50 thì bỏ mốc đó.
    partial = _signal(db, user, feed_trade_id=8, guard={**GUARD, "take_profit_pct": None, "trailing_pct": 80})
    out = service.follow_signal(db, user, partial.id, {"shares": 5, "price_vnd": 157000})
    assert [a["kind"] for a in out["alerts"]] == ["stop_loss"]


# ---------- Đánh giá mốc theo giá ----------


def test_stop_loss_triggers_once_and_reports_holding(db, user, feed, frozen_clock):
    _buy(db, user)  # 100 FPT giá 120.000, phí 18.000
    alert = _alert(db, user, price_vnd=118000)
    assert _check(db, user, feed) == {"checked": 1, "triggered": 0}  # giá 125.000
    set_price(feed, "FPT", 118500.0)
    assert _check(db, user, feed)["triggered"] == 0 and _reports(db, user) == []

    set_price(feed, "FPT", 117500.0)
    assert _check(db, user, feed) == {"checked": 1, "triggered": 1}
    row = _row(db, alert["id"])
    assert (row.status, row.triggered_at, row.triggered_price_vnd) == ("triggered", NOW, 117500)
    [report] = _reports(db, user)
    assert report.text.split("\n\n") == [
        "FPT vừa chạm mốc dừng lỗ 118.000 đ đại ca đã đặt: giá hiện tại 117.500 đ.",
        "Sổ thật của đại ca đang giữ 100 cổ phiếu FPT, giá vốn 120.180 đ, tạm lỗ 268.000 đ (-2,23%).",
        "Trợ lý chỉ báo, không đặt lệnh. Nếu đại ca đã bán thì bấm Đã bán để ghi sổ.",
    ]
    assert report.notify_done is True and report.model == "Mốc canh giá chứng khoán"
    choices, open_screen = report.actions
    assert (choices["id"], choices["type"], choices["label"]) == ("a1", "choices", "Mốc dừng lỗ FPT")
    assert choices["options"] == [
        {"label": "Đã bán", "value": f"Tôi đã bán FPT theo mốc canh giá số {alert['id']}"},
        {"label": "Giữ tiếp", "value": f"Tôi giữ tiếp FPT, bỏ qua mốc canh giá số {alert['id']}"},
        {
            "label": "Hỏi thêm về FPT",
            "value": f"Cho tôi xem số liệu về mã FPT (mốc canh giá số {alert['id']})",
        },
    ]
    assert open_screen == {
        "id": "a2",
        "type": "open_screen",
        "label": "Mở FPT",
        "screen": "stock_symbol",
        "params": {"symbol": "FPT"},
    }
    hidden = db.scalar(select(Message).where(Message.turn_id == report.turn_id, Message.role == "user"))
    assert hidden.hidden is True and f"alert_id={alert['id']}" in hidden.text

    # Không báo lặp: mốc đã chạm không còn được kiểm, giá rơi tiếp cũng không có tin mới.
    set_price(feed, "FPT", 110000.0)
    assert _check(db, user, feed) == {"checked": 0, "triggered": 0}
    assert len(_reports(db, user)) == 1
    assert [a["id"] for a in service.list_alerts(db, user, "triggered")] == [alert["id"]]  # giữ làm lịch sử


def test_stop_loss_and_take_profit_touch_exactly_at_price(db, user, feed, frozen_clock):
    stop = _alert(db, user, price_vnd=120000)
    take = _alert(db, user, "take_profit", symbol="ACB", price_vnd=21000)
    set_price(feed, "FPT", 120001.0)
    set_price(feed, "ACB", 20999.0)
    assert _check(db, user, feed) == {"checked": 2, "triggered": 0}
    set_price(feed, "FPT", 120000.0)  # dừng lỗ: giá <= mốc
    set_price(feed, "ACB", 21000.0)  # chốt lời: giá >= mốc
    assert _check(db, user, feed) == {"checked": 2, "triggered": 2}
    assert (_row(db, stop["id"]).status, _row(db, take["id"]).status) == ("triggered", "triggered")


def test_take_profit_for_symbol_not_held_has_single_button(db, user, feed, frozen_clock):
    alert = _alert(db, user, "take_profit", symbol="ACB", price_vnd=21000)
    set_price(feed, "ACB", 21300.0)
    assert _check(db, user, feed)["triggered"] == 1
    [report] = _reports(db, user)
    assert report.text.split("\n\n") == [
        "ACB vừa chạm mốc chốt lời 21.000 đ đại ca đã đặt: giá hiện tại 21.300 đ.",
        NOTICE_END,
    ]
    assert [o["label"] for o in report.actions[0]["options"]] == [
        "Hỏi thêm về ACB"
    ]  # không giữ thì không có Đã bán
    assert _row(db, alert["id"]).triggered_price_vnd == 21300


def test_trailing_tracks_peak_and_waits_for_start_price(db, user, feed, frozen_clock):
    _buy(db, user)
    alert = _alert(db, user, "trailing", start_price_vnd=130000, trail_pct=8)

    def step(price: float) -> tuple[int, int | None, str]:
        set_price(feed, "FPT", price)
        _check(db, user, feed)
        row = _row(db, alert["id"])
        return row.peak_price_vnd, service.alert_trigger_price(row), row.status

    assert step(128000.0) == (128000, None, "active")  # đỉnh mới nhưng chưa tới giá bắt đầu bám
    # Rơi hơn 8% từ đỉnh 128.000 nhưng chưa bám nên chưa chạm; đỉnh không tụt theo giá.
    assert step(115000.0) == (128000, None, "active")
    assert step(132000.0) == (132000, 121440, "active")  # vượt 130.000: bắt đầu bám, mức báo = đỉnh x 0,92
    assert step(135000.0) == (135000, 124200, "active")  # đỉnh lên thì mức báo lên theo
    assert step(126000.0) == (135000, 124200, "active")  # rơi chưa đủ 8%
    assert _reports(db, user) == []
    assert step(124200.0) == (135000, 124200, "triggered")  # rơi đủ 8% từ đỉnh

    row = _row(db, alert["id"])
    assert (row.triggered_price_vnd, row.triggered_at) == (124200, NOW)
    [report] = _reports(db, user)
    assert report.text.split("\n\n") == [
        "FPT vừa chạm mốc bám đỉnh đại ca đã đặt: đỉnh 135.000 đ, rơi 8% là 124.200 đ; giá hiện tại 124.200 đ.",
        "Sổ thật của đại ca đang giữ 100 cổ phiếu FPT, giá vốn 120.180 đ, tạm lãi 402.000 đ (+3,34%).",
        "Trợ lý chỉ báo, không đặt lệnh. Nếu đại ca đã bán thì bấm Đã bán để ghi sổ.",
    ]
    assert report.actions[0]["label"] == "Mốc bám đỉnh FPT"
    assert step(100000.0) == (135000, 124200, "triggered")  # đã chạm thì thôi, không báo lặp
    assert len(_reports(db, user)) == 1


def test_trailing_from_follow_gets_peak_from_first_check(db, user, feed, frozen_clock):
    out = service.follow_signal(db, user, _signal(db, user).id, {"shares": 10, "price_vnd": 157000})
    trail = out["alerts"][2]
    assert _check(db, user, feed) == {"checked": 3, "triggered": 0}  # FRT đang 160.900
    assert _row(db, trail["id"]).peak_price_vnd == 160900
    set_price(feed, "FRT", 171000.0)  # vượt giá bắt đầu bám 169.560
    _check(db, user, feed)
    assert service.alert_trigger_price(_row(db, trail["id"])) == 159030  # 171.000 x 0,93
    set_price(feed, "FRT", 158000.0)
    assert _check(db, user, feed)["triggered"] == 1
    assert {a["kind"] for a in service.list_alerts(db, user)} == {
        "stop_loss",
        "take_profit",
    }  # mốc khác còn canh


def test_alert_without_price_on_board_is_skipped(db, user, feed, frozen_clock):
    alert = _alert(db, user, price_vnd=118000)
    set_price(feed, "FPT", None)  # cổng trả giá trống
    assert _check(db, user, feed) == {"checked": 0, "triggered": 0}
    set_price(feed, "FPT", 0.0)
    assert _check(db, user, feed) == {"checked": 0, "triggered": 0}
    assert service.check_alerts(db, user, []) == {"checked": 0, "triggered": 0}  # bảng giá rỗng
    assert _row(db, alert["id"]).status == "active" and _reports(db, user) == []


@pytest.mark.parametrize("age", [None, -10, 180, 86_400])
def test_alert_ignores_unverified_prices_until_a_fresh_match_arrives(db, user, feed, frozen_clock, age):
    now = frozen_clock.timestamp()
    feed["price_times"]["FPT"] = None if age is None else now - age
    stop = _alert(db, user, price_vnd=118000)
    trail = _alert(db, user, "trailing", start_price_vnd=120000, trail_pct=5)
    assert trail["peak_price_vnd"] is None

    set_price(feed, "FPT", 135000.0)
    assert _check(db, user, feed) == {"checked": 0, "triggered": 0}
    assert _row(db, trail["id"]).peak_price_vnd is None
    set_price(feed, "FPT", 117000.0)
    assert _check(db, user, feed) == {"checked": 0, "triggered": 0}
    assert _row(db, stop["id"]).status == "active" and _reports(db, user) == []

    feed["price_times"]["FPT"] = now - 120
    client.clear_cache()
    assert _check(db, user, feed) == {"checked": 2, "triggered": 1}
    assert _row(db, stop["id"]).triggered_price_vnd == 117000
    assert len(_reports(db, user)) == 1


def test_alert_report_shares_stock_conversation_with_signals(db, user, feed, frozen_clock):
    service.sync_signals(db, user)
    feed["trades"] = [feed_trade(1)]
    service.sync_signals(db, user)  # tin báo tín hiệu mở phiên Chứng khoán
    _alert(db, user, price_vnd=126000)  # trên giá hiện tại 125.000: lần kiểm tới báo ngay
    assert _check(db, user, feed)["triggered"] == 1
    signal_report, alert_report = _reports(db, user)
    assert signal_report.conversation_id == alert_report.conversation_id
    [conv] = chat_service.list_conversations(db, user, None, 10)["items"]
    assert conv["title"] == "Chứng khoán"
    for banned in ("nên bán", "nên mua", "khuyến nghị"):
        assert banned not in alert_report.text.lower()


# ---------- Job ----------


def test_job_checks_owners_and_skips_round_when_feed_is_down(db, user, feed, frozen_clock):
    tz = "Asia/Ho_Chi_Minh"
    owner2 = User(name="Chủ hai", username="chuhai", password_hash="!", timezone=tz, role="owner")
    member = User(name="Mẹ", username="methu", password_hash="!", timezone=tz, role="member")
    db.add_all([owner2, member])
    db.flush()
    user2 = UserContext(user_id=owner2.id, timezone=tz)
    mine = _alert(db, user, price_vnd=118000)
    trail = _alert(db, user, "trailing", start_price_vnd=130000, trail_pct=8)
    theirs = _alert(db, user2, price_vnd=110000)
    stray = StockAlert(user_id=member.id, symbol="FPT", kind="stop_loss", price_vnd=200000, status="active")
    db.add(stray)
    db.flush()

    # Cổng hỏng: bỏ vòng, không báo sai, không đổi gì.
    set_price(feed, "FPT", 117000.0)
    feed["status"] = 503
    assert jobs.check_stock_alerts() == 0
    assert _row(db, mine["id"]).status == "active" and _row(db, trail["id"]).peak_price_vnd == 125000
    assert _reports(db, user) == []

    feed["status"] = 200
    feed["calls"].clear()
    assert jobs.check_stock_alerts() == 1  # chỉ mốc 118.000 của chủ thứ nhất chạm
    assert len(feed["calls"]) == 1  # một lần gọi cổng cho mọi người
    assert (_row(db, mine["id"]).status, _row(db, theirs["id"]).status) == ("triggered", "active")
    assert _row(db, stray.id).status == "active"  # người nhà không dùng Chứng khoán, job không đụng
    assert len(_reports(db, user)) == 1 and _reports(db, user2) == []
    assert db.scalar(select(Message).where(Message.user_id == member.id)) is None

    client.clear_cache()
    assert jobs.check_stock_alerts() == 0 and len(_reports(db, user)) == 1  # không báo lặp
    set_price(feed, "FPT", 109000.0)
    assert jobs.check_stock_alerts() == 1
    assert len(_reports(db, user2)) == 1


def test_job_does_not_call_feed_without_active_alerts(db, user, feed, frozen_clock, monkeypatch):
    assert jobs.check_stock_alerts() == 0 and feed["calls"] == []
    _alert(db, user, price_vnd=118000)
    feed["calls"].clear()
    monkeypatch.setenv("STOCK_FEED_URL", "")
    from app.core.config import get_settings

    get_settings.cache_clear()
    client.clear_cache()
    assert jobs.check_stock_alerts() == 0 and feed["calls"] == []  # chưa nối cổng thì bỏ vòng


# ---------- API ----------


def test_alerts_api_crud_and_validation(auth_client, feed):
    stop = _data(
        auth_client.post(f"{BASE}/alerts", json={"symbol": "fpt", "kind": "stop_loss", "price_vnd": 118000}),
        201,
    )
    assert set(stop) == ALERT_KEYS
    assert (stop["symbol"], stop["status"], stop["trigger_price_vnd"]) == ("FPT", "active", 118000)
    trail = _data(
        auth_client.post(
            f"{BASE}/alerts",
            json={
                "symbol": "FPT",
                "kind": "trailing",
                "start_price_vnd": 130000,
                "trail_pct": 7.5,
                "note": "theo dõi",
            },
        ),
        201,
    )
    assert (trail["trail_pct"], trail["peak_price_vnd"], trail["trigger_price_vnd"]) == (7.5, 125000, None)
    newer = _data(
        auth_client.post(f"{BASE}/alerts", json={"symbol": "FPT", "kind": "stop_loss", "price_vnd": 119000}),
        201,
    )
    acb = _data(
        auth_client.post(f"{BASE}/alerts", json={"symbol": "ACB", "kind": "take_profit", "price_vnd": 22000}),
        201,
    )

    active = _data(auth_client.get(f"{BASE}/alerts"))["items"]  # mặc định active, mới nhất trước
    assert [a["id"] for a in active] == [acb["id"], newer["id"], trail["id"]]
    assert [
        a["id"] for a in _data(auth_client.get(f"{BASE}/alerts", params={"status": "cancelled"}))["items"]
    ] == [stop["id"]]
    assert len(_data(auth_client.get(f"{BASE}/alerts", params={"status": "all"}))["items"]) == 4
    only_fpt = _data(auth_client.get(f"{BASE}/alerts", params={"symbol": "fpt"}))["items"]
    assert {a["symbol"] for a in only_fpt} == {"FPT"} and len(only_fpt) == 2
    assert auth_client.get(f"{BASE}/alerts", params={"status": "khac"}).status_code == 400

    for body, needle in (
        ({"symbol": "FPT", "kind": "stop_loss"}, "Giá dừng lỗ là số đồng nguyên dương."),
        (
            {"symbol": "FPT", "kind": "trailing", "start_price_vnd": 130000, "trail_pct": 60},
            "từ 1 tới 50 phần trăm",
        ),
        ({"symbol": "FPT", "kind": "trailing", "trail_pct": 8}, "Giá bắt đầu bám"),
    ):
        resp = auth_client.post(f"{BASE}/alerts", json=body)
        assert resp.status_code == 400 and needle in str(resp.json()["data"]["fields"]), body
    for body in (
        {"symbol": "FPT", "kind": "limit", "price_vnd": 1000},
        {"symbol": "FPT", "kind": "stop_loss", "price_vnd": 0},
        {"symbol": "FPT", "kind": "stop_loss", "price_vnd": 118000, "shares": 10},
    ):
        assert auth_client.post(f"{BASE}/alerts", json=body).status_code == 400, body
    outside = auth_client.post(
        f"{BASE}/alerts", json={"symbol": "XYZ", "kind": "stop_loss", "price_vnd": 10000}
    )
    assert outside.status_code == 400 and "Mã XYZ không thuộc rổ cổ phiếu" in outside.json()["message"]

    assert _data(auth_client.delete(f"{BASE}/alerts/{newer['id']}")) == {"deleted": newer["id"]}
    assert auth_client.delete(f"{BASE}/alerts/{newer['id']}").status_code == 404
    assert (
        len(_data(auth_client.get(f"{BASE}/alerts", params={"status": "all"}))["items"]) == 3
    )  # xóa hẳn dòng

    feed["status"] = 500
    client.clear_cache()
    down = auth_client.post(
        f"{BASE}/alerts", json={"symbol": "FPT", "kind": "stop_loss", "price_vnd": 118000}
    )
    assert down.status_code == 502 and down.json()["data"]["code"] == "STOCK_FEED_UNAVAILABLE"
    assert "không trả lời" in down.json()["message"]


def test_alerts_show_on_overview_symbol_and_portfolio(auth_client, db, user, feed):
    _data(
        auth_client.post(
            f"{BASE}/trades", json={"symbol": "FPT", "side": "buy", "shares": 100, "price_vnd": 120000}
        ),
        201,
    )
    for body in (
        {"symbol": "FPT", "kind": "trailing", "start_price_vnd": 124000, "trail_pct": 8},
        {"symbol": "FPT", "kind": "stop_loss", "price_vnd": 118000},
        {"symbol": "ACB", "kind": "take_profit", "price_vnd": 22000},
    ):
        _data(auth_client.post(f"{BASE}/alerts", json=body), 201)

    overview = _data(auth_client.get(f"{BASE}/overview"))["data"]
    assert overview["active_alerts"] == 3
    [holding] = overview["portfolio"]["holdings"]
    assert [a["kind"] for a in holding["alerts"]] == ["stop_loss", "trailing"]
    # Đỉnh lúc đặt 125.000 đã qua giá bắt đầu bám 124.000 nên mốc đang bám, có mức sẽ báo.
    assert holding["alerts"][1]["trigger_price_vnd"] == 115000

    [fpt] = _data(auth_client.get(f"{BASE}/portfolio"))["holdings"]
    assert [a["kind"] for a in fpt["alerts"]] == ["stop_loss", "trailing"] and set(
        fpt["alerts"][0]
    ) == ALERT_KEYS

    frt = _data(auth_client.get(f"{BASE}/symbols/FRT"))["data"]
    assert frt["alerts"] == [] and frt["my"] is None
    _data(
        auth_client.post(f"{BASE}/alerts", json={"symbol": "FRT", "kind": "stop_loss", "price_vnd": 150000}),
        201,
    )
    frt = _data(auth_client.get(f"{BASE}/symbols/FRT"))["data"]
    assert [(a["kind"], a["price_vnd"]) for a in frt["alerts"]] == [
        ("stop_loss", 150000)
    ]  # chưa giữ vẫn hiện mốc


def test_follow_api_create_alerts_flag(auth_client, db, user, feed):
    first = _signal(db, user)
    second = _signal(db, user, feed_trade_id=6)
    out = _data(
        auth_client.post(f"{BASE}/signals/{first.id}/follow", json={"shares": 10, "price_vnd": 157000})
    )
    assert set(out) == {"signal", "trade", "alerts"}
    assert [(a["kind"], a["price_vnd"], a["start_price_vnd"], a["trail_pct"]) for a in out["alerts"]] == [
        ("stop_loss", 146010, None, None),
        ("take_profit", 180550, None, None),
        ("trailing", None, 169560, 7.0),
    ]
    assert {a["signal_id"] for a in out["alerts"]} == {first.id}

    off = _data(
        auth_client.post(
            f"{BASE}/signals/{second.id}/follow",
            json={"shares": 5, "price_vnd": 160000, "create_alerts": False},
        )
    )
    assert off["alerts"] == []
    kept = _data(auth_client.get(f"{BASE}/alerts", params={"symbol": "FRT"}))["items"]
    assert {a["signal_id"] for a in kept} == {first.id} and len(kept) == 3  # mốc cũ không bị đụng
    # Ghi lệnh tay không nhận create_alerts.
    bad = auth_client.post(
        f"{BASE}/trades",
        json={"symbol": "FPT", "side": "buy", "shares": 1, "price_vnd": 1000, "create_alerts": True},
    )
    assert bad.status_code == 400


# ---------- Công cụ AI ----------


def test_set_alert_tool_asks_back_when_numbers_are_missing(db, user, feed, frozen_clock):
    base = {"symbol": "FPT", "price_vnd": None, "start_price_vnd": None, "trail_pct": None, "note": None}
    for kind, more in (
        ("stop_loss", {}),
        ("take_profit", {}),
        ("trailing", {"trail_pct": 8}),
        ("trailing", {}),
    ):
        with pytest.raises(AiError) as err:
            _run(db, user, "set_stock_alert", **{**base, **more, "kind": kind})
        assert err.value.code == "VALIDATION_ERROR" and "Hỏi lại người dùng" in err.value.message
        assert "không tự đề xuất" in err.value.message
    assert service.count_active_alerts(db, user.user_id) == 0
    with pytest.raises(AiError) as err:
        _run(
            db, user, "set_stock_alert", **{**base, "symbol": "XYZ", "kind": "stop_loss", "price_vnd": 10000}
        )
    assert "không thuộc rổ cổ phiếu" in err.value.message
    with pytest.raises(AiError) as err:
        _run(
            db,
            user,
            "set_stock_alert",
            **{**base, "kind": "trailing", "start_price_vnd": 130000, "trail_pct": 70},
        )
    assert "từ 1 tới 50 phần trăm" in err.value.message


def test_set_list_cancel_alert_tools(db, user, feed, frozen_clock):
    base = {"symbol": "fpt", "price_vnd": None, "start_price_vnd": None, "trail_pct": None, "note": None}
    out = _run(db, user, "set_stock_alert", **{**base, "kind": "stop_loss", "price_vnd": 118000})
    stop_id = out.result["da_dat"]["alert_id"]
    assert out.result["da_dat"] == {
        "alert_id": stop_id,
        "ma": "FPT",
        "loai": "dừng lỗ",
        "gia_moc_vnd": 118000,
        "muc_se_bao_vnd": 118000,
        "trang_thai": "dang_canh",
    }
    assert (out.result["gia_hien_tai_vnd"], out.result["se_bao_ngay_lan_kiem_toi"]) == (125000, False)
    assert "không tự bán" in out.result["ghi_chu"] and "lệnh điều kiện" in out.result["ghi_chu"]
    assert out.actions[0]["screen"] == "stock_symbol"

    high = _run(db, user, "set_stock_alert", **{**base, "kind": "stop_loss", "price_vnd": 126000}).result
    assert high["se_bao_ngay_lan_kiem_toi"] is True  # mốc dừng lỗ cao hơn giá hiện tại
    trail = _run(
        db, user, "set_stock_alert", **{**base, "kind": "trailing", "start_price_vnd": 130000, "trail_pct": 8}
    ).result
    assert trail["da_dat"] == {
        "alert_id": trail["da_dat"]["alert_id"],
        "ma": "FPT",
        "loai": "bám đỉnh",
        "gia_bat_dau_bam_vnd": 130000,
        "roi_tu_dinh_pct": 8.0,
        "dinh_da_thay_vnd": 125000,
        "dang_bam": False,
        "trang_thai": "dang_canh",
    }
    assert "se_bao_ngay_lan_kiem_toi" not in trail

    listed = _run(db, user, "list_stock_alerts", status=None, symbol=None).result
    assert [(a["loai"], a["trang_thai"]) for a in listed["moc_canh_gia"]] == [
        ("bám đỉnh", "dang_canh"),
        ("dừng lỗ", "dang_canh"),
    ]
    assert "không tự bán" in listed["ghi_chu"]
    replaced = _run(db, user, "list_stock_alerts", status="cancelled", symbol="FPT").result["moc_canh_gia"]
    assert [a["alert_id"] for a in replaced] == [stop_id]

    # Mốc 126.000 chạm ngay ở lần kiểm tới; mốc đã chạm thì không hủy nữa.
    _check(db, user, feed)
    touched = _run(db, user, "list_stock_alerts", status="triggered", symbol=None).result["moc_canh_gia"][0]
    assert (touched["trang_thai"], touched["gia_luc_cham_vnd"], touched["cham_luc"]) == (
        "da_cham",
        125000,
        "10:00 04/12/2026",
    )
    with pytest.raises(AiError) as err:
        _run(db, user, "cancel_stock_alert", alert_id=touched["alert_id"])
    assert err.value.code == "CONFLICT" and "đã chạm" in err.value.message
    gone = _run(db, user, "cancel_stock_alert", alert_id=trail["da_dat"]["alert_id"]).result["da_huy"]
    assert (gone["loai"], gone["trang_thai"]) == ("bám đỉnh", "da_huy")
    assert service.count_active_alerts(db, user.user_id) == 0
    with pytest.raises(AiError) as err:
        _run(db, user, "cancel_stock_alert", alert_id=999999)
    assert err.value.code == "NOT_FOUND"


def test_decide_tool_creates_alerts_only_when_asked(db, user, feed, frozen_clock):
    args = {
        "decision": "followed",
        "shares": 10,
        "price_vnd": 157000,
        "fee_vnd": None,
        "traded_at": None,
        "note": None,
    }
    quiet = _run(
        db, user, "decide_stock_signal", signal_id=_signal(db, user).id, create_alerts=None, **args
    ).result
    assert quiet["moc_canh_gia_da_dat"] == [] and "mốc canh giá" not in quiet["ghi_chu"]
    assert service.count_active_alerts(db, user.user_id) == 0

    second = _signal(db, user, feed_trade_id=6)
    asked = _run(db, user, "decide_stock_signal", signal_id=second.id, create_alerts=True, **args).result
    assert [
        (a["loai"], a.get("gia_moc_vnd"), a.get("gia_bat_dau_bam_vnd")) for a in asked["moc_canh_gia_da_dat"]
    ] == [
        ("dừng lỗ", 146010, None),
        ("chốt lời", 180550, None),
        ("bám đỉnh", None, 169560),
    ]
    assert {a["dat_theo_signal_id"] for a in asked["moc_canh_gia_da_dat"]} == {second.id}
    assert "không tự bán" in asked["ghi_chu"]


def test_overview_symbol_and_portfolio_tools_show_alerts(db, user, feed, frozen_clock):
    _buy(db, user)
    _alert(db, user, price_vnd=118000)
    _alert(db, user, symbol="FRT", kind="take_profit", price_vnd=170000)
    assert _run(db, user, "get_stock_overview").result["moc_canh_gia_dang_canh"] == 2
    [fpt] = _run(db, user, "get_stock_portfolio").result["dang_giu"]
    assert [(a["loai"], a["gia_moc_vnd"]) for a in fpt["moc_canh_gia"]] == [("dừng lỗ", 118000)]
    frt = _run(db, user, "get_stock_symbol", symbol="FRT").result
    assert [(a["loai"], a["gia_moc_vnd"]) for a in frt["moc_canh_gia_dang_canh"]] == [("chốt lời", 170000)]
    assert frt["so_that_dang_giu"] is None
