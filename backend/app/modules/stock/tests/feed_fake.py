"""Cổng số liệu chứng khoán giả bằng httpx.MockTransport, dùng chung cho các bài kiểm của module stock."""

from datetime import UTC, datetime

import httpx
import pytest

from app.core import clock
from app.core.config import get_settings
from app.integrations.stock_feed import client

KEY = "khoa-chung-khoan-gia-123"  # gitleaks:allow (khóa giả cho bài kiểm)
NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)  # 10:00 giờ Việt Nam
GUARD = {
    "stop_loss_pct": -7,
    "trail_after_pct": 8,
    "trailing_pct": 7,
    "take_profit_pct": 15,
    "max_hold_days": 30,
}

OVERVIEW = {
    "now": NOW.timestamp(),
    "index": {"value": 1659.55, "change_pct": 0.59},
    "session": {"label": "đang giao dịch", "live": True, "last_scan_at": NOW.timestamp() - 60},
    "last_trade_id": 5,
    "bots": [
        {
            "id": "chuyen-gia",
            "name": "Chuyên gia",
            "description": "Chọn mã theo điểm cơ bản rồi mới xét đà giá.",
            "paused": False,
            "uses_claude": True,
            "start": 10000000.0,
            "cash": 7012887.0,
            "equity": 10064521.0,
            "pnl": 64521.0,
            "pnl_pct": 0.645,
            "closed": 0,
            "wins": 0,
            "losses": 0,
            "started_at": NOW.timestamp() - 86400,
            "guard": GUARD,
            "positions": [
                {
                    "symbol": "FRT",
                    "shares": 19,
                    "avg_price": 157216.47,
                    "price": 160900.0,
                    "cost_usd": 2987113.0,
                    "value_usd": 3057100.0,
                    "pnl_usd": 69987.0,
                    "pnl_pct": 2.34,
                    "opened_at": NOW.timestamp() - 3600,
                    "sellable_at": NOW.timestamp() + 2 * 86400,
                }
            ],
        }
    ],
    "board": [
        {"symbol": "ACB", "name": "ACB", "exchange": "HOSE", "sector": "Ngân hàng", "price": 20100.0,
         "ref": 19850.0, "ceiling": 21200.0, "floor": 18500.0, "change_pct": 1.26, "volume": 3954100,
         "foreign_net_bn": 22.76, "fund_score": 0.55, "pe": 7.16, "pb": 1.11, "roe_pct": 16.23,
         "market_cap_bn": 115218},
        {"symbol": "FPT", "name": "FPT", "exchange": "HOSE", "sector": "Công nghệ", "price": 125000.0,
         "ref": 126000.0, "ceiling": 134800.0, "floor": 117200.0, "change_pct": -0.79, "volume": 2100000,
         "foreign_net_bn": -3.1, "fund_score": 0.71, "pe": 21.4, "pb": 5.3, "roe_pct": 27.5,
         "market_cap_bn": 184000},
        {"symbol": "FRT", "name": "Bán lẻ FPT", "exchange": "HOSE", "sector": "Bán lẻ", "price": 160900.0,
         "ref": 150400.0, "ceiling": 160900.0, "floor": 139900.0, "change_pct": 6.98, "volume": 1195300,
         "foreign_net_bn": 10.1, "fund_score": None, "pe": 19.79, "pb": 5.13, "roe_pct": 29.11,
         "market_cap_bn": 26894},
    ],
}  # fmt: skip

SYMBOL_FRT = {
    "symbol": "FRT",
    "name": "Bán lẻ FPT",
    "exchange": "HOSE",
    "sector": "Bán lẻ",
    "price": 160900.0,
    "ref": 150400.0,
    "ceiling": 160900.0,
    "floor": 139900.0,
    "change_pct": 6.98,
    "volume": 1195300,
    "updated_at": NOW.timestamp() - 30,
    "bids": [[160800.0, 300]],
    "asks": [[160900.0, 94600]],
    "technical": {"vol_ratio": 2.44, "rsi": 63.9, "ma20": 149000.0, "ma50": 145500.0, "high20": 151800.0,
                  "below_high_pct": 0.0, "avg_value_bn": 120.5, "foreign_net_bn": 10.1, "score": 0.73},
    "fundamentals": {"symbol": "FRT", "name": "Bán lẻ FPT", "sector": "Bán lẻ", "is_bank": False,
                     "period": "Q3/2026", "published": "2026-10-30", "market_cap_bn": 26894, "pe": 19.79,
                     "pb": 5.13, "pe_own_median": 40.06, "roe_pct": 29.11, "roa_pct": 5.05,
                     "net_margin_pct": 2.74, "gross_margin_pct": 19.83, "debt_to_equity": 3.68,
                     "dividend_yield_pct": None, "revenue_growth_pct": 33.7, "profit_growth_pct": 101.3,
                     "profit_growth_ttm_pct": 120.4, "npl_pct": None, "nim_pct": None, "casa_pct": None,
                     "broker_rating": "BUY", "broker_target": 192000.0, "foreign_pct": 34.24,
                     "fetched_at": NOW.timestamp() - 600},
    "scores": {"value": 0.404, "quality": 0.354, "growth": 0.82, "total": 0.511, "peers": 100,
               "peer_group": "cả rổ"},
    "profile": {"1 tháng (%)": 11.7, "3 tháng (%)": 18.0, "6 tháng (%)": 35.4},
    "news": [{"ts": NOW.timestamp() - 86400, "title": "FRT mở rộng chuỗi Long Châu", "summary": "Tóm tắt.",
              "source": "Markettimes", "sentiment": "tích cực", "url": "https://example.com/frt"}],
    "verdicts": [{"bot_id": "claude", "bot": "Claude", "ts": NOW.timestamp() - 3600, "decision": "buy",
                  "confidence": 0.6, "reason": "Vượt đỉnh 20 phiên kèm khối lượng lớn."}],
    "bot_views": [{"bot_id": "chuyen-gia", "bot": "Chuyên gia", "status": "đang giữ",
                   "reasons": ["điểm cơ bản 0.51"]}],
    "holders": [{"bot_id": "chuyen-gia", "bot": "Chuyên gia", "shares": 19, "avg_price": 157216.47,
                 "pnl_pct": 2.34, "sellable_at": NOW.timestamp() + 2 * 86400}],
    "candles": [{"day": "2026-12-03", "o": 150000.0, "h": 151800.0, "l": 149000.0, "c": 150400.0,
                 "v": 800000.0}],
}  # fmt: skip


def feed_trade(trade_id: int, bot_id: str = "chuyen-gia", **over) -> dict:
    """Một lệnh như cổng `/trades` trả: mặc định bot mua 19 FRT giá 156.981, vừa khớp."""
    names = {"chuyen-gia": "Chuyên gia", "theo-da": "Theo đà", "bat-day": "Bắt đáy", "claude": "Claude"}
    trade = {
        "id": trade_id,
        "ts": NOW.timestamp() - 30,
        "bot_id": bot_id,
        "bot": names.get(bot_id, bot_id),
        "symbol": "FRT",
        "side": "buy",
        "shares": 19,
        "price": 156981.0,
        "amount": 2987112.96,
        "pnl": None,
        "reason": "điểm cơ bản 0.51, vượt đỉnh 20 phiên. lô lẻ, 30% tài sản",
        "sellable_at": NOW.timestamp() + 2 * 86400,
        "guard": GUARD,
    }
    trade.update(over)
    return trade


def set_price(state: dict, symbol: str, price: float | None) -> None:
    """Đổi giá một mã trên bảng của cổng giả (None là mất giá) và xóa đệm 15 giây của client."""
    state["prices"][symbol] = price
    client.clear_cache()


@pytest.fixture
def frozen_clock(monkeypatch):
    monkeypatch.setattr(clock, "now", lambda: NOW)
    return NOW


CRYPTO_OVERVIEW = {
    "now": 1796400000.0, "running": True, "currency": "USD", "btc_change_1h": -0.67,
    "heartbeat": {"scan_count": 16, "watching": 252},
    "market": {"tracked": 5045, "finished": 4000, "dead_pct": 64.5},
    "bots": [{"id": "song-moi", "name": "Sóng mới", "equity": 97.37, "pnl_pct": -2.63, "positions": [{"symbol": "QI"}]}],
    "totals": {"bots": 1, "running": 1, "start": 100.0, "equity": 97.37, "cash": 89.5, "pnl": -2.63, "pnl_pct": -2.63},
    "live": [{"ts": 1796399990.0, "bot": "Sóng mới", "agent": "Phân tích", "symbol": "QI", "message": "điểm 0.58", "kind": "pass"}],
    "trades": [{"id": 1, "ts": 1796399000.0, "bot": "Sóng mới", "symbol": "QI", "side": "buy", "amount": 7.86, "pnl": None}],
}


@pytest.fixture
def feed(monkeypatch):
    """Trạng thái cổng giả: đổi `status` để giả cổng hỏng, thêm vào `trades` để giả bot vừa đặt lệnh."""
    state: dict = {
        "status": 200, "trades": [], "calls": [], "ignore_cursor": False, "prices": {}, "price_times": {}
    }

    def handle(request: httpx.Request) -> httpx.Response:
        state["calls"].append(request)
        if request.headers.get("x-integration-key") != KEY:
            return httpx.Response(401, json={"detail": "Sai khóa"})
        if state["status"] != 200:
            return httpx.Response(state["status"])
        path = request.url.path
        if path.endswith("/crypto/overview"):
            return httpx.Response(200, json=CRYPTO_OVERVIEW)
        if path.endswith("/overview"):
            now = clock.now().timestamp()
            board = [
                {
                    **row,
                    "price": state["prices"].get(row["symbol"], row["price"]),
                    "price_at": state["price_times"].get(row["symbol"], now),
                }
                for row in OVERVIEW["board"]
            ]
            return httpx.Response(200, json={**OVERVIEW, "board": board})
        if "/symbol/" in path:
            if path.rsplit("/", 1)[-1] != "FRT":
                return httpx.Response(404, json={"detail": "Không có mã này trong rổ."})
            return httpx.Response(200, json=SYMBOL_FRT)
        if path.endswith("/trades"):
            after, limit = int(request.url.params["after_id"]), int(request.url.params["limit"])
            after = 0 if state["ignore_cursor"] else after
            rows = sorted((t for t in state["trades"] if t["id"] > after), key=lambda t: t["id"])[:limit]
            return httpx.Response(200, json={"trades": rows, "last_id": rows[-1]["id"] if rows else after})
        return httpx.Response(404)

    monkeypatch.setenv("STOCK_FEED_URL", "http://feed.fake/api/ck/feed/")
    monkeypatch.setenv("STOCK_FEED_KEY", KEY)
    get_settings.cache_clear()
    client.set_transport(httpx.MockTransport(handle))
    yield state
    client.set_transport(None)
    get_settings.cache_clear()
