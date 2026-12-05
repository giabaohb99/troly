"""Cổng số liệu chứng khoán của bot giả lập (kho botgiaolap, `/api/ck/feed`): chỉ đọc.

Ba đường: `/overview` (chỉ số, phiên, các bot, bảng giá rổ cổ phiếu), `/symbol/{MÃ}` (hồ sơ một mã), `/trades` (lệnh
của bot, đọc dần theo id tăng). Bot chạy tiền giả lập trên giá thật; trợ lý chỉ đọc, không đặt lệnh ở đâu cả.

`STOCK_FEED_URL` là gốc cổng (ví dụ `http://host.docker.internal:8790/api/ck/feed`); `STOCK_FEED_KEY` có thì gửi ở
header `X-Integration-Key`. Đệm ngắn trong tiến trình: overview 15 giây, mỗi mã 30 giây; `/trades` không đệm.
Thiếu URL thì `StockFeedNotConnected`; lỗi mạng, quá giờ hoặc cổng trả lỗi thì `StockFeedUnavailable`; mã ngoài rổ
thì `StockSymbolUnknown`. Nơi gọi (thẻ màn hình, công cụ AI, job) hiện câu lỗi chứ không làm hỏng lượt.
"""

import logging
import threading
import time

import httpx

from app.core.config import get_settings
from app.core.errors import AppError

log = logging.getLogger("troly.stock_feed")

USER_AGENT = "troly-tro-ly-ca-nhan/1.0"
TIMEOUT = 5.0
OVERVIEW_CACHE_SECONDS = 15
SYMBOL_CACHE_SECONDS = 30
CRYPTO_CACHE_SECONDS = 3  # màn Tiền ảo hỏi lại vài giây một lần để xem bot chạy trực tiếp
TRADES_PAGE = 100

_transport: httpx.BaseTransport | None = None
_cache_lock = threading.Lock()
_cache: dict[str, tuple[float, dict]] = {}


class StockFeedNotConnected(AppError):
    status = 409
    code = "STOCK_FEED_NOT_CONNECTED"
    message = "Chưa nối dịch vụ bot chứng khoán giả lập."


class StockFeedUnavailable(AppError):
    status = 502
    code = "STOCK_FEED_UNAVAILABLE"
    message = "Dịch vụ bot chứng khoán giả lập đang không trả lời, thử lại sau."


class StockSymbolUnknown(AppError):
    status = 404
    code = "STOCK_SYMBOL_UNKNOWN"
    message = "Mã này không thuộc rổ cổ phiếu mà bot giả lập theo dõi."


def set_transport(transport: httpx.BaseTransport | None) -> None:
    """Bài kiểm thay cổng thật bằng MockTransport; đổi transport thì xóa đệm."""
    global _transport
    _transport = transport
    clear_cache()


def clear_cache() -> None:
    with _cache_lock:
        _cache.clear()


def is_configured() -> bool:
    return bool(get_settings().stock_feed_url)


def _get(path: str, params: dict | None = None) -> dict:
    s = get_settings()
    if not s.stock_feed_url:
        raise StockFeedNotConnected()
    headers = {"User-Agent": USER_AGENT}
    if s.stock_feed_key:
        headers["X-Integration-Key"] = s.stock_feed_key
    try:
        with httpx.Client(transport=_transport, timeout=TIMEOUT) as client:
            resp = client.get(s.stock_feed_url.rstrip("/") + path, params=params, headers=headers)
    except httpx.HTTPError as exc:
        log.warning("Gọi cổng chứng khoán lỗi mạng", extra={"error": type(exc).__name__, "path": path})
        raise StockFeedUnavailable() from exc
    if resp.status_code == 404 and path.startswith("/symbol/"):
        raise StockSymbolUnknown()
    if resp.status_code in (401, 403):
        log.warning("Cổng chứng khoán từ chối khóa", extra={"status": resp.status_code})
        raise StockFeedUnavailable("Dịch vụ bot chứng khoán giả lập từ chối khóa tích hợp.")
    if resp.status_code != 200:
        log.warning("Cổng chứng khoán trả lỗi", extra={"status": resp.status_code, "path": path})
        raise StockFeedUnavailable()
    try:
        data = resp.json()
    except ValueError as exc:
        raise StockFeedUnavailable() from exc
    if not isinstance(data, dict):
        raise StockFeedUnavailable()
    return data


def _cached(key: str, seconds: int, path: str) -> dict:
    now = time.monotonic()
    with _cache_lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < seconds:
            return hit[1]
    data = _get(path)
    with _cache_lock:
        _cache[key] = (now, data)
    return data


def fetch_overview() -> dict:
    """`{now, index, session, last_trade_id, bots[], board[]}`. Tiền là đồng (kể cả trường tên `_usd` của bot),
    thời gian là giây epoch. Nơi gọi không sửa dict trả về (dùng chung với đệm)."""
    return _cached("overview", OVERVIEW_CACHE_SECONDS, "/overview")


def fetch_crypto_overview() -> dict:
    """Bên tiền ảo của bot giả lập (đơn vị USD, chỉ để xem): `{now, running, btc_change_1h, heartbeat, market, bots[],
    totals, live[] (việc các agent vừa làm, mới trước), trades[]}`. Bot bản cũ chưa có đường này thì báo dịch vụ hỏng."""
    return _cached("crypto", CRYPTO_CACHE_SECONDS, "/crypto/overview")


def fetch_symbol(symbol: str) -> dict:
    """Hồ sơ một mã: giá, sổ lệnh, kỹ thuật, cơ bản, điểm, tin, nhận định của Claude, từng bot nghĩ gì, nến ngày."""
    symbol = symbol.strip().upper()
    return _cached(f"symbol:{symbol}", SYMBOL_CACHE_SECONDS, f"/symbol/{symbol}")


def fetch_trades(after_id: int = 0, limit: int = TRADES_PAGE) -> list[dict]:
    """Lệnh của các bot có id lớn hơn `after_id`, id tăng dần, tối đa `limit` dòng."""
    data = _get("/trades", {"after_id": max(int(after_id), 0), "limit": max(1, min(int(limit), TRADES_PAGE))})
    trades = data.get("trades")
    if not isinstance(trades, list):
        raise StockFeedUnavailable()
    return trades
