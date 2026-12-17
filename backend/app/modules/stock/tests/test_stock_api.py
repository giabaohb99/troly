"""API màn Chứng khoán: thẻ overview và symbol (cả lúc cổng hỏng), sổ thật, tín hiệu, quyền chỉ chủ tài khoản."""

from datetime import datetime, timedelta

from app.ai.registry import get_tool, get_tool_definitions
from app.core.config import get_settings
from app.integrations.stock_feed import client as feed_client
from app.modules.stock import service
from app.modules.stock.models import StockSignal
from app.modules.stock.tests.feed_fake import GUARD, KEY, NOW, feed_trade
from app.registry import feature_enabled, features

BASE = "/api/v1/stock"
LOGIN = "/api/v1/auth/login"


def _data(resp, status=200):
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert body["success"] is True
    return body["data"]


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


def test_overview_joins_feed_with_real_ledger(auth_client, db, user, feed):
    _data(auth_client.post(f"{BASE}/cash", json={"kind": "deposit", "amount_vnd": 20_000_000}), 201)
    _data(
        auth_client.post(
            f"{BASE}/trades", json={"symbol": "fpt", "side": "buy", "shares": 100, "price_vnd": 120000}
        ),
        201,
    )
    _signal(db, user)
    _signal(db, user, feed_trade_id=6, status="expired")

    card = _data(auth_client.get(f"{BASE}/overview"))
    assert (card["status"], card["message"]) == ("ok", None)
    data = card["data"]
    assert set(data) == {
        "index", "session", "bots", "totals", "benchmark", "board", "portfolio", "new_signals", "active_alerts"
    }
    assert data["totals"] is None and data["benchmark"] is None  # cổng bản cũ chưa trả hai trường này: chuyển nguyên null
    assert data["active_alerts"] == 0
    assert data["index"] == {"value": 1659.55, "change_pct": 0.59} and data["session"]["live"] is True
    assert data["bots"][0]["id"] == "chuyen-gia" and data["bots"][0]["positions"][0]["symbol"] == "FRT"
    held = {row["symbol"]: row["held_shares"] for row in data["board"]}
    assert held == {"ACB": 0, "FPT": 100, "FRT": 0}
    assert data["board"][1]["price"] == 125000.0 and data["board"][2]["fund_score"] is None
    p = data["portfolio"]
    assert (p["deposited_vnd"], p["cash_vnd"], p["prices_ok"]) == (20_000_000, 7_982_000, True)
    assert (p["holdings_value_vnd"], p["total_value_vnd"], p["pnl_vnd"]) == (12_500_000, 20_482_000, 482_000)
    assert p["holdings"][0]["avg_price_vnd"] == 120180 and p["holdings"][0]["name"] == "FPT"
    assert data["new_signals"] == 1
    assert feed["calls"][0].headers["x-integration-key"] == KEY


def test_overview_is_error_card_when_feed_is_down(auth_client, feed):
    feed["status"] = 500
    card = _data(auth_client.get(f"{BASE}/overview"))  # vẫn 200, màn hình không chết
    assert card == {
        "status": "error",
        "message": "Dịch vụ bot chứng khoán đang không trả lời, thử lại sau.",
        "data": None,
    }
    # Sổ thật vẫn xem được, chỉ thiếu giá.
    _data(
        auth_client.post(
            f"{BASE}/trades", json={"symbol": "FPT", "side": "buy", "shares": 10, "price_vnd": 100000}
        ),
        201,
    )
    p = _data(auth_client.get(f"{BASE}/portfolio"))
    assert p["prices_ok"] is False and p["total_value_vnd"] is None and p["holdings"][0]["value_vnd"] is None
    assert p["cash_vnd"] == -1_001_500 and p["holdings"][0]["cost_vnd"] == 1_001_500


def test_overview_is_disabled_card_without_feed_url(auth_client, feed, monkeypatch):
    monkeypatch.setenv("STOCK_FEED_URL", "")
    get_settings.cache_clear()
    card = _data(auth_client.get(f"{BASE}/overview"))
    assert (card["status"], card["data"]) == ("disabled", None) and "Chưa nối" in card["message"]
    assert feed["calls"] == []


def test_symbol_card_adds_my_holding_and_signals(auth_client, db, user, feed):
    _data(
        auth_client.post(
            f"{BASE}/trades", json={"symbol": "FRT", "side": "buy", "shares": 10, "price_vnd": 157000}
        ),
        201,
    )
    for i in range(12):
        _signal(db, user, feed_trade_id=10 + i)
    _signal(db, user, feed_trade_id=99, symbol="FPT")

    card = _data(auth_client.get(f"{BASE}/symbols/frt"))
    assert card["status"] == "ok"
    data = card["data"]
    assert (data["symbol"], data["price"], data["fundamentals"]["pe"]) == ("FRT", 160900.0, 19.79)
    assert data["candles"][0]["day"] == "2026-12-03" and data["bot_views"][0]["status"] == "đang giữ"
    assert data["my"] == {
        "symbol": "FRT",
        "name": "Bán lẻ FPT",
        "shares": 10,
        "avg_price_vnd": 157236,
        "cost_vnd": 1_572_355,
        "price_vnd": 160900,
        "value_vnd": 1_609_000,
        "pnl_vnd": 36_645,
        "pnl_pct": 2.33,
        "alerts": [],
    }
    assert data["alerts"] == []
    assert len(data["signals"]) == 10 and {s["symbol"] for s in data["signals"]} == {"FRT"}
    assert data["signals"][0]["levels"]["stop_price_vnd"] == 145992

    again = _data(auth_client.get(f"{BASE}/symbols/FRT"))
    assert again["data"]["my"]["shares"] == 10  # lần hai lấy hồ sơ từ đệm 30 giây của cổng
    assert sum(1 for c in feed["calls"] if "/symbol/" in c.url.path) == 1


def test_symbol_card_errors(auth_client, feed):
    unknown = _data(auth_client.get(f"{BASE}/symbols/XXX"))
    assert (unknown["status"], unknown["data"]) == ("error", None) and "rổ cổ phiếu" in unknown["message"]
    bad = auth_client.get(f"{BASE}/symbols/khong-phai-ma")
    assert bad.status_code == 400 and "symbol" in bad.json()["data"]["fields"]
    feed["status"] = 502
    down = _data(auth_client.get(f"{BASE}/symbols/FRT"))
    assert down["status"] == "error" and down["data"] is None
    feed["status"] = 200
    ok_card = _data(auth_client.get(f"{BASE}/symbols/FRT"))
    assert ok_card["status"] == "ok" and ok_card["data"]["my"] is None and ok_card["data"]["signals"] == []


def test_trades_and_cash_crud(auth_client, feed):
    bought = _data(
        auth_client.post(
            f"{BASE}/trades",
            json={
                "symbol": "FPT",
                "side": "buy",
                "shares": 100,
                "price_vnd": 120000,
                "traded_at": "2026-12-01T09:30:00+07:00",
                "note": "lô đầu",
            },
        ),
        201,
    )
    assert set(bought) == {
        "id", "symbol", "side", "shares", "price_vnd", "fee_vnd", "traded_at", "signal_id", "note",
    }  # fmt: skip
    assert (bought["fee_vnd"], bought["note"], bought["signal_id"]) == (18000, "lô đầu", None)
    assert datetime.fromisoformat(bought["traded_at"]) == datetime.fromisoformat("2026-12-01T09:30:00+07:00")
    sold = _data(
        auth_client.post(
            f"{BASE}/trades",
            json={"symbol": "FPT", "side": "sell", "shares": 40, "price_vnd": 125000, "fee_vnd": 12000},
        ),
        201,
    )
    assert [t["id"] for t in _data(auth_client.get(f"{BASE}/trades"))["items"]] == [sold["id"], bought["id"]]
    assert len(_data(auth_client.get(f"{BASE}/trades", params={"limit": 1}))["items"]) == 1

    over = auth_client.post(
        f"{BASE}/trades", json={"symbol": "FPT", "side": "sell", "shares": 61, "price_vnd": 125000}
    )
    assert over.status_code == 400 and "Không ghi bán 61 cổ phiếu FPT" in over.json()["message"]
    for body in (
        {"symbol": "FPT", "side": "buy", "shares": 0, "price_vnd": 1000},
        {"symbol": "FPT", "side": "buy", "shares": 10, "price_vnd": -5},
        {"symbol": "FPT", "side": "buy", "shares": 10, "price_vnd": 1000, "extra": 1},
        {"symbol": "FPT", "side": "buy", "shares": 10, "price_vnd": 1000, "traded_at": "2026-12-01T09:30:00"},
    ):
        assert auth_client.post(f"{BASE}/trades", json=body).status_code == 400, body

    blocked = auth_client.delete(f"{BASE}/trades/{bought['id']}")
    assert blocked.status_code == 400 and "Không xóa được" in blocked.json()["message"]
    assert _data(auth_client.delete(f"{BASE}/trades/{sold['id']}")) == {"deleted": sold["id"]}
    assert auth_client.delete(f"{BASE}/trades/{sold['id']}").status_code == 404

    cash = _data(
        auth_client.post(f"{BASE}/cash", json={"kind": "deposit", "amount_vnd": 15_000_000, "note": "lương"}),
        201,
    )
    assert set(cash) == {"id", "kind", "amount_vnd", "happened_at", "note"}
    _data(auth_client.post(f"{BASE}/cash", json={"kind": "withdraw", "amount_vnd": 1_000_000}), 201)
    assert auth_client.post(f"{BASE}/cash", json={"kind": "deposit", "amount_vnd": 0}).status_code == 400
    assert len(_data(auth_client.get(f"{BASE}/cash"))["items"]) == 2
    p = _data(auth_client.get(f"{BASE}/portfolio"))
    assert (p["deposited_vnd"], p["cash_vnd"]) == (14_000_000, 14_000_000 - 12_018_000)
    assert _data(auth_client.delete(f"{BASE}/cash/{cash['id']}")) == {"deleted": cash["id"]}
    assert auth_client.delete(f"{BASE}/cash/{cash['id']}").status_code == 404


def test_signals_list_follow_and_skip(auth_client, db, user, feed):
    first = _signal(db, user)
    second = _signal(db, user, feed_trade_id=6, symbol="FPT", price_vnd=None, shares=None)
    _signal(db, user, feed_trade_id=7, status="expired")

    items = _data(auth_client.get(f"{BASE}/signals"))["items"]
    assert [s["status"] for s in items] == ["expired", "new", "new"]  # mặc định all, mới nhất trước
    assert set(items[2]) == {
        "id", "bot_id", "bot_name", "symbol", "side", "shares", "price_vnd", "amount_vnd", "pnl_vnd", "reason",
        "traded_at", "status", "decided_at", "trade_id", "guard", "levels",
    }  # fmt: skip
    levels = items[2]["levels"]
    assert (levels["stop_price_vnd"], levels["trail_start_price_vnd"], levels["take_profit_price_vnd"]) == (
        145992,
        169539,
        180528,
    )
    assert datetime.fromisoformat(levels["sellable_at"]) == NOW + timedelta(days=2)
    assert datetime.fromisoformat(items[2]["traded_at"]) == NOW - timedelta(minutes=1)
    assert items[1]["levels"] is None
    new_only = _data(auth_client.get(f"{BASE}/signals", params={"status": "new", "limit": 1}))["items"]
    assert [s["id"] for s in new_only] == [second.id]
    assert auth_client.get(f"{BASE}/signals", params={"status": "khac"}).status_code == 400

    out = _data(
        auth_client.post(f"{BASE}/signals/{first.id}/follow", json={"shares": 10, "price_vnd": 157000})
    )
    assert (out["signal"]["status"], out["signal"]["trade_id"]) == ("followed", out["trade"]["id"])
    assert (out["trade"]["symbol"], out["trade"]["side"], out["trade"]["signal_id"]) == (
        "FRT",
        "buy",
        first.id,
    )
    assert out["trade"]["fee_vnd"] == 2355
    again = auth_client.post(f"{BASE}/signals/{first.id}/follow", json={"shares": 10, "price_vnd": 157000})
    assert again.status_code == 409 and "không quyết lại được" in again.json()["message"]
    assert auth_client.post(f"{BASE}/signals/{first.id}/skip").status_code == 409
    missing = auth_client.post(f"{BASE}/signals/{second.id}/follow", json={"shares": 10})
    assert missing.status_code == 400

    skipped = _data(auth_client.post(f"{BASE}/signals/{second.id}/skip"))
    assert skipped["status"] == "skipped" and skipped["decided_at"] is not None
    assert auth_client.post(f"{BASE}/signals/999999/skip").status_code == 404
    assert len(_data(auth_client.get(f"{BASE}/trades"))["items"]) == 1


def test_only_owner_can_use_stock(client, user, feed, db):
    owner_h = {
        "Authorization": "Bearer "
        + client.post(LOGIN, json={"email": "dai.ca@example.com", "password": "matkhau-thu-123"}).json()[
            "data"
        ]["access_token"]
    }
    created = client.post("/api/v1/accounts", json={"name": "Mẹ", "username": "methu"}, headers=owner_h)
    temp = created.json()["data"]["temp_password"]
    login = client.post(LOGIN, json={"email": "methu", "password": temp}).json()["data"]
    member_h = {"Authorization": f"Bearer {login['access_token']}"}
    client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp, "new_password": "matkhau-cua-me-1"},
        headers=member_h,
    )
    for method, path in (
        ("get", "/overview"),
        ("get", "/symbols/FRT"),
        ("get", "/signals"),
        ("get", "/portfolio"),
        ("get", "/trades"),
        ("get", "/cash"),
        ("post", "/trades"),
        ("post", "/cash"),
        ("post", "/signals/1/skip"),
        ("delete", "/trades/1"),
        ("get", "/alerts"),
        ("post", "/alerts"),
        ("delete", "/alerts/1"),
    ):
        resp = getattr(client, method)(BASE + path, headers=member_h)
        assert resp.status_code == 403, path
        assert resp.json()["data"]["code"] == "OWNER_ONLY"
    assert client.get(f"{BASE}/overview", headers=owner_h).status_code == 200
    assert client.get(f"{BASE}/overview").status_code == 401

    # Cờ cho app và công cụ AI: chủ thấy, người nhà không.
    owner_status = client.get("/api/v1/system/status", headers=owner_h).json()["data"]
    member_status = client.get("/api/v1/system/status", headers=member_h).json()["data"]
    assert owner_status["features"]["stock"] is True and member_status["features"]["stock"] is False
    names = {d["name"] for d in get_tool_definitions("owner")}
    stock_tools = {
        "get_stock_overview", "get_stock_symbol", "list_stock_signals", "decide_stock_signal",
        "record_stock_trade", "record_stock_cash", "get_stock_portfolio", "set_stock_alert",
        "list_stock_alerts", "cancel_stock_alert",
    }  # fmt: skip
    assert stock_tools <= names
    assert stock_tools.isdisjoint({d["name"] for d in get_tool_definitions("member")})
    assert get_tool("decide_stock_signal", "member") is None and get_tool("decide_stock_signal") is not None


def test_feature_flag_hides_module(monkeypatch):
    assert feature_enabled("stock") is True and features("owner")["stock"] is True
    assert features("member")["stock"] is False
    monkeypatch.setenv("FEATURE_STOCK", "false")
    get_settings.cache_clear()
    try:
        assert feature_enabled("stock") is False and features("owner")["stock"] is False
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


def test_overview_counts_only_new_signals_after_sync(auth_client, db, user, feed, frozen_clock):
    feed["trades"] = [feed_trade(1, ts=NOW.timestamp() - 7200)]
    service.sync_signals(db, user)
    feed["trades"].append(feed_trade(2, "theo-da"))
    service.sync_signals(db, user)
    assert _data(auth_client.get(f"{BASE}/overview"))["data"]["new_signals"] == 1


def test_crypto_overview_passes_the_feed_through_and_survives_a_dead_feed(auth_client, feed):
    card = _data(auth_client.get(f"{BASE}/crypto/overview"))
    assert (card["status"], card["message"]) == ("ok", None)
    data = card["data"]
    assert data["currency"] == "USD" and data["running"] is True and data["totals"]["bots"] == 1
    assert data["bots"][0]["positions"][0]["symbol"] == "QI" and data["live"][0]["agent"] == "Phân tích"

    feed_client.clear_cache()
    feed["status"] = 500
    down = _data(auth_client.get(f"{BASE}/crypto/overview"))
    assert down["status"] == "error" and down["data"] is None and "không trả lời" in down["message"]


def test_overviews_preserve_paper_execution_costs(auth_client, feed, monkeypatch):
    from app.modules.stock.tests.feed_fake import CRYPTO_OVERVIEW, OVERVIEW

    receipt = {"shares": 200, "price": 12050, "fee": 3615, "tax": 0, "amount": 2413615}
    monkeypatch.setitem(OVERVIEW["bots"][0], "receipts", [receipt])
    monkeypatch.setitem(OVERVIEW["bots"][0], "exit_only", True)
    coin = {"quantity": 3.25, "price": 2.5, "fee": 0.02, "friction": 0.05}
    monkeypatch.setitem(CRYPTO_OVERVIEW, "trades", [coin])

    stock = _data(auth_client.get(f"{BASE}/overview"))["data"]["bots"][0]
    assert stock["exit_only"] is True and stock["receipts"] == [receipt]
    assert _data(auth_client.get(f"{BASE}/crypto/overview"))["data"]["trades"] == [coin]
