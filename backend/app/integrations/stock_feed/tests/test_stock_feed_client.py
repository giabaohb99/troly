"""Client cổng số liệu chứng khoán: khóa ở header, đệm ngắn, lỗi riêng có câu tiếng Việt."""

import httpx
import pytest

from app.core.config import get_settings
from app.integrations.stock_feed import client

KEY = "khoa-chung-khoan-gia-123"  # gitleaks:allow (khóa giả cho bài kiểm)


@pytest.fixture
def feed(monkeypatch):
    state: dict = {"status": 200, "calls": [], "fail": None}

    def handle(request: httpx.Request) -> httpx.Response:
        state["calls"].append(request)
        if state["fail"] is not None:
            raise state["fail"]
        if state["status"] != 200:
            return httpx.Response(state["status"])
        path = request.url.path
        if path.endswith("/overview"):
            return httpx.Response(200, json={"index": {"value": 1659.55}, "bots": [], "board": []})
        if path.endswith("/symbol/FRT"):
            return httpx.Response(200, json={"symbol": "FRT", "price": 160900.0})
        if "/symbol/" in path:
            return httpx.Response(404, json={"detail": "Không có mã này trong rổ."})
        if path.endswith("/trades"):
            return httpx.Response(200, json={"trades": [{"id": 6}], "last_id": 6})
        return httpx.Response(404)

    monkeypatch.setenv("STOCK_FEED_URL", "http://feed.fake/api/ck/feed")
    monkeypatch.setenv("STOCK_FEED_KEY", KEY)
    get_settings.cache_clear()
    client.set_transport(httpx.MockTransport(handle))
    yield state
    client.set_transport(None)
    get_settings.cache_clear()


def test_overview_sends_key_and_is_cached(feed):
    assert client.fetch_overview()["index"]["value"] == 1659.55
    assert client.fetch_overview()["bots"] == []
    [request] = feed["calls"]  # lần hai lấy từ đệm
    assert str(request.url) == "http://feed.fake/api/ck/feed/overview"
    assert request.headers["x-integration-key"] == KEY

    client.clear_cache()
    client.fetch_overview()
    assert len(feed["calls"]) == 2


def test_symbol_is_cached_per_symbol_and_unknown_symbol_has_own_error(feed):
    assert client.fetch_symbol(" frt ")["price"] == 160900.0
    client.fetch_symbol("FRT")
    assert [r.url.path for r in feed["calls"]] == ["/api/ck/feed/symbol/FRT"]
    with pytest.raises(client.StockSymbolUnknown) as err:
        client.fetch_symbol("XXX")
    assert err.value.status == 404 and "rổ cổ phiếu" in err.value.message


def test_trades_are_not_cached_and_pass_cursor(feed):
    assert client.fetch_trades(5) == [{"id": 6}]
    client.fetch_trades(5, limit=1000)
    assert [dict(r.url.params) for r in feed["calls"]] == [
        {"after_id": "5", "limit": "100"},
        {"after_id": "5", "limit": "100"},
    ]


def test_no_key_header_when_key_is_empty(feed, monkeypatch):
    monkeypatch.setenv("STOCK_FEED_KEY", "")
    get_settings.cache_clear()
    client.fetch_overview()
    assert "x-integration-key" not in feed["calls"][0].headers


def test_feed_errors_become_unavailable_with_vietnamese_message(feed):
    feed["status"] = 500
    with pytest.raises(client.StockFeedUnavailable) as err:
        client.fetch_overview()
    assert err.value.status == 502 and "đang không trả lời" in err.value.message

    feed["status"], feed["fail"] = 200, httpx.ConnectTimeout("quá giờ")
    with pytest.raises(client.StockFeedUnavailable):
        client.fetch_trades(0)

    feed["fail"], feed["status"] = None, 401
    with pytest.raises(client.StockFeedUnavailable) as err:
        client.fetch_overview()
    assert "từ chối khóa" in err.value.message


def test_missing_url_means_not_connected(feed, monkeypatch):
    monkeypatch.setenv("STOCK_FEED_URL", "")
    get_settings.cache_clear()
    assert client.is_configured() is False
    with pytest.raises(client.StockFeedNotConnected):
        client.fetch_overview()
    assert feed["calls"] == []
