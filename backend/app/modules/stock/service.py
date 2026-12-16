"""Chứng khoán: tín hiệu từ lệnh của bot giả lập, sổ danh mục thật, số liệu ghép cho màn hình và công cụ AI.

Số liệu thị trường và lệnh của bot đọc từ cổng `integrations/stock_feed` (bot chạy tiền giả lập trên giá thật). Sổ
thật là lệnh người dùng tự đặt trên app công ty chứng khoán rồi ghi lại ở đây; trợ lý không bao giờ đặt lệnh và
không nối tài khoản chứng khoán. Mọi câu chữ chỉ thuật lại số liệu và việc bot đã làm, không khuyên mua bán.

Luật sổ thật:
- Bỏ trống phí: mua 0,15% giá trị lệnh, bán 0,25% (phí 0,15% cộng thuế 0,1%), làm tròn đồng.
- Giá vốn bình quân gia quyền, gồm phí mua. Bán thì rút giá vốn theo tỉ lệ số bán.
- Tiền mặt = nạp - rút - tiền mua (gồm phí) + tiền bán (đã trừ phí). Lãi lỗ danh mục = tổng giá trị - (nạp - rút).
- Bán quá số đang giữ tại thời điểm lệnh thì từ chối; xóa lệnh mua làm sổ âm cũng từ chối.

Mốc canh giá (dừng lỗ, chốt lời, bám đỉnh): người dùng tự đặt mốc cho một mã, job so với giá của cổng rồi báo vào
chat khi giá chạm. Trợ lý chỉ báo, không tự bán, không khuyên mức giá; muốn tự động bán thì người dùng đặt lệnh
điều kiện trên app công ty chứng khoán. Mỗi mã mỗi loại một mốc đang canh, đặt mốc mới thì thay mốc cũ, bán hết
mã thì các mốc của mã tự hủy.
"""

import logging
import math
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import NamedTuple

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.ai import actions as act
from app.core import clock
from app.core.context import UserContext
from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.core.models import User
from app.integrations.stock_feed import client
from app.modules.chat import service as chat_service
from app.modules.setting import service as setting_service
from app.modules.stock.models import StockAlert, StockCash, StockSignal, StockTrade

log = logging.getLogger("troly.stock")

SYMBOL_RE = re.compile(r"^[A-Z0-9]{2,10}$")
BUY_FEE_BP = 15  # 0,15% phí mua
SELL_FEE_BP = 25  # 0,15% phí bán cộng 0,1% thuế
MAX_SHARES = 100_000_000
MAX_PRICE_VND = 100_000_000  # giá một cổ phiếu
MAX_AMOUNT_VND = 1_000_000_000_000
NOTE_MAX = 500
FUTURE_SLACK = timedelta(days=1)

SIGNAL_STATUSES = ("new", "followed", "skipped", "expired")
SIGNAL_EXPIRE_DAYS = 5
# Lần đồng bộ đầu (chưa có tín hiệu nào): lệnh của bot cũ hơn ngần này phút là lệnh cũ, nhập ở trạng thái expired
# và không báo. Lệnh vừa khớp trong khoảng này vẫn là tín hiệu mới (cổng trống rồi bot mới có lệnh đầu tiên).
FIRST_SYNC_FRESH_MINUTES = 10
SYNC_MAX_PAGES = 20
GUARD_KEYS = ("stop_loss_pct", "trail_after_pct", "trailing_pct", "take_profit_pct", "max_hold_days")

SETTING_NOTIFY_BOTS = "stock.notify_bots"
SETTING_CONVERSATION = "stock.conversation_id"
CONVERSATION_TITLE = "Chứng khoán"
REPORT_MODEL = "Bot chứng khoán"
SCREEN_MAIN = "stock"
SCREEN_SYMBOL = "stock_symbol"
ALERT_KINDS = ("stop_loss", "take_profit", "trailing")
ALERT_STATUSES = ("active", "triggered", "cancelled")
ALERT_LABEL = {"stop_loss": "dừng lỗ", "take_profit": "chốt lời", "trailing": "bám đỉnh"}
ALERT_MODEL = "Mốc canh giá chứng khoán"
TRAIL_PCT_MIN, TRAIL_PCT_MAX = 1, 50
ALERT_PRICE_MAX_AGE_SECONDS = 180
# Câu nhắc đi kèm mọi chỗ nói về mốc canh giá.
ALERT_NOTICE = (
    "Trợ lý chỉ báo khi giá chạm mốc, không tự bán. Muốn tự động bán thì đặt lệnh điều kiện trên app công ty "
    "chứng khoán với cùng mức giá."
)

DISCLAIMER = "Đây là lệnh của bot, không phải lời khuyên. Đại ca tự quyết có làm theo hay không."
SIDE_LABEL = {"buy": "mua", "sell": "bán"}


# ---------- Tiện ích ----------


def _round(value: float) -> int:
    return int(math.floor(value + 0.5))


def format_vnd(amount: int) -> str:
    return f"{amount:,}".replace(",", ".") + " đ"


def _format_pct(value: float, signed: bool = False) -> str:
    text = f"{value:+g}" if signed else f"{value:g}"
    return text.replace(".", ",") + "%"


def normalize_symbol(symbol: str) -> str:
    value = (symbol or "").strip().upper()
    if not SYMBOL_RE.match(value):
        raise ValidationError(fields={"symbol": "Mã chứng khoán gồm 2 tới 10 chữ hoặc số, ví dụ FPT."})
    return value


def default_fee(side: str, shares: int, price_vnd: int) -> int:
    """Phí mặc định khi người dùng không ghi: mua 0,15%, bán 0,25% giá trị lệnh, làm tròn đồng."""
    rate = BUY_FEE_BP if side == "buy" else SELL_FEE_BP
    return (shares * price_vnd * rate + 5000) // 10000


def from_epoch(value) -> datetime | None:
    if isinstance(value, bool) or not isinstance(value, int | float) or value <= 0:
        return None
    return datetime.fromtimestamp(value, UTC)


def to_int(value) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return _round(value)


# ---------- Sổ thật: chạy lại sổ lệnh ----------


class LedgerRow(NamedTuple):
    symbol: str
    side: str
    shares: int
    price_vnd: int
    fee_vnd: int
    traded_at: datetime
    id: float  # lệnh chưa lưu xếp sau cùng trong cùng thời điểm


class Oversell(Exception):
    def __init__(self, symbol: str, held: int, wanted: int):
        super().__init__(symbol)
        self.symbol, self.held, self.wanted = symbol, held, wanted


@dataclass
class Position:
    shares: int = 0
    cost_vnd: int = 0


@dataclass
class Ledger:
    positions: dict[str, Position]
    realized_pnl_vnd: int
    cash_change_vnd: int  # tiền bán (đã trừ phí) trừ tiền mua (gồm phí)


def replay(rows: list[LedgerRow]) -> Ledger:
    """Chạy lại sổ lệnh theo thời gian. Bán quá số đang giữ ở thời điểm đó thì ném Oversell."""
    positions: dict[str, Position] = {}
    realized = cash = 0
    for row in sorted(rows, key=lambda r: (r.traded_at, r.id)):
        pos = positions.setdefault(row.symbol, Position())
        value = row.shares * row.price_vnd
        if row.side == "buy":
            pos.shares += row.shares
            pos.cost_vnd += value + row.fee_vnd
            cash -= value + row.fee_vnd
            continue
        if row.shares > pos.shares:
            raise Oversell(row.symbol, pos.shares, row.shares)
        if row.shares == pos.shares:
            removed = pos.cost_vnd
        else:
            removed = (pos.cost_vnd * row.shares * 2 + pos.shares) // (pos.shares * 2)
        realized += value - row.fee_vnd - removed
        cash += value - row.fee_vnd
        pos.shares -= row.shares
        pos.cost_vnd -= removed
    return Ledger(positions, realized, cash)


def _ledger_rows(session: Session, user_id: int) -> list[LedgerRow]:
    trades = session.scalars(select(StockTrade).where(StockTrade.user_id == user_id))
    return [
        LedgerRow(t.symbol, t.side, t.shares, t.price_vnd, t.fee_vnd, t.traded_at, float(t.id))
        for t in trades
    ]


def held_shares(session: Session, user_id: int) -> dict[str, int]:
    """Số cổ phiếu thật đang giữ theo mã (bỏ mã đã bán hết)."""
    ledger = replay(_ledger_rows(session, user_id))
    return {symbol: pos.shares for symbol, pos in ledger.positions.items() if pos.shares > 0}


# ---------- Sổ thật: lệnh ----------


def serialize_trade(t: StockTrade) -> dict:
    return {
        "id": t.id,
        "symbol": t.symbol,
        "side": t.side,
        "shares": t.shares,
        "price_vnd": t.price_vnd,
        "fee_vnd": t.fee_vnd,
        "traded_at": t.traded_at,
        "signal_id": t.signal_id,
        "note": t.note,
    }


def _clean_note(note: str | None) -> str | None:
    value = (note or "").strip()
    if len(value) > NOTE_MAX:
        raise ValidationError(fields={"note": f"Ghi chú tối đa {NOTE_MAX} ký tự."})
    return value or None


def _clean_time(value: datetime | None, field: str, now: datetime) -> datetime:
    if value is None:
        return now
    if value.tzinfo is None:
        raise ValidationError(fields={field: "Thời điểm cần có múi giờ."})
    if value > now + FUTURE_SLACK:
        raise ValidationError(fields={field: "Thời điểm không được ở tương lai."})
    return value


def _lock_stock_account(session: Session, user_id: int) -> None:
    """Take the account lock before touching trades, signals or alerts in a tool batch."""
    # FOR NO KEY UPDATE permits concurrent FK references to the user from other modules.
    session.scalar(select(User.id).where(User.id == user_id).with_for_update(key_share=True))


def _insert_trade(session: Session, user_id: int, data: dict, signal_id: int | None = None) -> StockTrade:
    symbol = normalize_symbol(data.get("symbol") or "")
    side = data.get("side")
    if side not in ("buy", "sell"):
        raise ValidationError(fields={"side": "Chiều lệnh là buy (mua) hoặc sell (bán)."})
    shares, price = data.get("shares"), data.get("price_vnd")
    if isinstance(shares, bool) or not isinstance(shares, int) or not 0 < shares <= MAX_SHARES:
        raise ValidationError(fields={"shares": "Số cổ phiếu là số nguyên dương."})
    if isinstance(price, bool) or not isinstance(price, int) or not 0 < price <= MAX_PRICE_VND:
        raise ValidationError(fields={"price_vnd": "Giá một cổ phiếu là số đồng nguyên dương."})
    fee = data.get("fee_vnd")
    if fee is None:
        fee = default_fee(side, shares, price)
    elif isinstance(fee, bool) or not isinstance(fee, int) or not 0 <= fee <= MAX_AMOUNT_VND:
        raise ValidationError(fields={"fee_vnd": "Phí là số đồng nguyên, không âm."})
    now = clock.now()
    traded_at = _clean_time(data.get("traded_at"), "traded_at", now)
    note = _clean_note(data.get("note"))

    rows = _ledger_rows(session, user_id)
    rows.append(LedgerRow(symbol, side, shares, price, fee, traded_at, math.inf))
    try:
        ledger = replay(rows)
    except Oversell as exc:
        raise ValidationError(
            f"Không ghi bán {exc.wanted} cổ phiếu {exc.symbol} được: lúc đó sổ chỉ đang giữ {exc.held}.",
            fields={"shares": f"Đang giữ {exc.held} cổ phiếu {exc.symbol}."},
        ) from exc
    trade = StockTrade(
        user_id=user_id,
        symbol=symbol,
        side=side,
        shares=shares,
        price_vnd=price,
        fee_vnd=fee,
        traded_at=traded_at,
        signal_id=signal_id,
        note=note,
    )
    session.add(trade)
    session.flush()
    if side == "sell" and ledger.positions[symbol].shares == 0:
        _cancel_active_alerts(session, user_id, symbol)  # bán hết mã thì không còn gì để canh
    return trade


def create_trade(session: Session, user: UserContext, data: dict) -> dict:
    """`data`: symbol, side, shares, price_vnd, fee_vnd (bỏ trống thì tính mặc định), traded_at, note."""
    _lock_stock_account(session, user.user_id)
    return serialize_trade(_insert_trade(session, user.user_id, data))


def list_trades(
    session: Session, user: UserContext, limit: int = 100, symbol: str | None = None
) -> list[dict]:
    stmt = select(StockTrade).where(StockTrade.user_id == user.user_id)
    if symbol:
        stmt = stmt.where(StockTrade.symbol == normalize_symbol(symbol))
    stmt = stmt.order_by(StockTrade.traded_at.desc(), StockTrade.id.desc()).limit(max(1, min(limit, 500)))
    return [serialize_trade(t) for t in session.scalars(stmt)]


def delete_trade(session: Session, user: UserContext, trade_id: int) -> int:
    _lock_stock_account(session, user.user_id)
    trade = session.scalar(
        select(StockTrade).where(StockTrade.id == trade_id, StockTrade.user_id == user.user_id)
    )
    if trade is None:
        raise NotFoundError("Không tìm thấy lệnh này trong sổ.")
    rows = [r for r in _ledger_rows(session, user.user_id) if r.id != float(trade.id)]
    try:
        replay(rows)
    except Oversell as exc:
        raise ValidationError(
            f"Không xóa được lệnh này: số {exc.symbol} đã bán sẽ vượt số còn giữ. Xóa lệnh bán liên quan trước."
        ) from exc
    # Tín hiệu nối với lệnh này giữ trạng thái đã làm theo, chỉ mất liên kết (khóa ngoại SET NULL).
    session.execute(
        update(StockSignal)
        .where(StockSignal.user_id == user.user_id, StockSignal.trade_id == trade.id)
        .values(trade_id=None)
    )
    session.delete(trade)
    session.flush()
    return trade_id


# ---------- Sổ thật: nạp, rút ----------


def serialize_cash(c: StockCash) -> dict:
    return {
        "id": c.id,
        "kind": c.kind,
        "amount_vnd": c.amount_vnd,
        "happened_at": c.happened_at,
        "note": c.note,
    }


def create_cash(session: Session, user: UserContext, data: dict) -> dict:
    """`data`: kind (deposit, withdraw), amount_vnd, happened_at, note."""
    kind, amount = data.get("kind"), data.get("amount_vnd")
    if kind not in ("deposit", "withdraw"):
        raise ValidationError(fields={"kind": "Loại là deposit (nạp) hoặc withdraw (rút)."})
    if isinstance(amount, bool) or not isinstance(amount, int) or not 0 < amount <= MAX_AMOUNT_VND:
        raise ValidationError(fields={"amount_vnd": "Số tiền là số đồng nguyên dương."})
    now = clock.now()
    row = StockCash(
        user_id=user.user_id,
        kind=kind,
        amount_vnd=amount,
        happened_at=_clean_time(data.get("happened_at"), "happened_at", now),
        note=_clean_note(data.get("note")),
    )
    session.add(row)
    session.flush()
    return serialize_cash(row)


def list_cash(session: Session, user: UserContext, limit: int = 200) -> list[dict]:
    stmt = (
        select(StockCash)
        .where(StockCash.user_id == user.user_id)
        .order_by(StockCash.happened_at.desc(), StockCash.id.desc())
        .limit(max(1, min(limit, 500)))
    )
    return [serialize_cash(c) for c in session.scalars(stmt)]


def delete_cash(session: Session, user: UserContext, cash_id: int) -> int:
    row = session.scalar(select(StockCash).where(StockCash.id == cash_id, StockCash.user_id == user.user_id))
    if row is None:
        raise NotFoundError("Không tìm thấy khoản nạp rút này.")
    session.delete(row)
    session.flush()
    return cash_id


def _deposited(session: Session, user_id: int) -> int:
    """Nạp trừ rút."""
    rows = dict(
        session.execute(
            select(StockCash.kind, func.coalesce(func.sum(StockCash.amount_vnd), 0))
            .where(StockCash.user_id == user_id)
            .group_by(StockCash.kind)
        ).all()
    )
    return int(rows.get("deposit", 0)) - int(rows.get("withdraw", 0))


# ---------- Danh mục ----------


def _holding(
    symbol: str, pos: Position, price: int | None, name: str | None, alerts: list[dict] | None = None
) -> dict:
    value = pos.shares * price if price is not None else None
    pnl = value - pos.cost_vnd if value is not None else None
    return {
        "symbol": symbol,
        "name": name or symbol,
        "shares": pos.shares,
        "avg_price_vnd": _round(pos.cost_vnd / pos.shares),
        "cost_vnd": pos.cost_vnd,
        "price_vnd": price,
        "value_vnd": value,
        "pnl_vnd": pnl,
        "pnl_pct": round(pnl / pos.cost_vnd * 100, 2) if pnl is not None and pos.cost_vnd > 0 else None,
        "alerts": alerts or [],
    }


def _board_index(board: list[dict] | None) -> dict[str, dict]:
    return {row.get("symbol"): row for row in board or [] if isinstance(row, dict)}


def build_portfolio(session: Session, user_id: int, board: list[dict] | None) -> dict:
    """Danh mục thật định giá theo bảng giá của cổng (`board`). `board` None (cổng hỏng) hoặc thiếu giá một mã
    đang giữ thì `prices_ok` false và các trường giá trị là null; tiền mặt, giá vốn, lãi đã chốt vẫn có. Mỗi mã
    đang giữ kèm `alerts` là các mốc canh giá đang canh của mã."""
    ledger = replay(_ledger_rows(session, user_id))
    alerts = active_alerts_by_symbol(session, user_id)
    deposited = _deposited(session, user_id)
    cash = deposited + ledger.cash_change_vnd
    index = _board_index(board)
    holdings = []
    for symbol in sorted(ledger.positions):
        pos = ledger.positions[symbol]
        if pos.shares <= 0:
            continue
        row = index.get(symbol) or {}
        holdings.append(_holding(symbol, pos, to_int(row.get("price")), row.get("name"), alerts.get(symbol)))
    prices_ok = all(h["price_vnd"] is not None for h in holdings)
    holdings_value = sum(h["value_vnd"] for h in holdings) if prices_ok else None
    total = cash + holdings_value if holdings_value is not None else None
    pnl = total - deposited if total is not None else None
    return {
        "deposited_vnd": deposited,
        "cash_vnd": cash,
        "holdings": holdings,
        "holdings_value_vnd": holdings_value,
        "total_value_vnd": total,
        "pnl_vnd": pnl,
        "pnl_pct": round(pnl / deposited * 100, 2) if pnl is not None and deposited > 0 else None,
        "realized_pnl_vnd": ledger.realized_pnl_vnd,
        "prices_ok": prices_ok,
    }


def _board_or_none() -> list[dict] | None:
    try:
        return client.fetch_overview().get("board") or []
    except (client.StockFeedNotConnected, client.StockFeedUnavailable):
        return None


def get_portfolio(session: Session, user: UserContext) -> dict:
    return build_portfolio(session, user.user_id, _board_or_none())


def current_price(symbol: str) -> int | None:
    """Giá khớp còn mới dùng để xem trước mốc canh giá."""
    row = _board_index(_board_or_none()).get(symbol) or {}
    return _fresh_alert_price(row, clock.now().timestamp())


# ---------- Tín hiệu ----------


def signal_levels(price_vnd: int, guard: dict, sellable_at: datetime | None) -> dict:
    """Mốc bán của bot tính từ giá mua và bộ luật giữ hàng của bot, làm tròn đồng."""

    def at(key: str) -> int | None:
        pct = guard.get(key)
        if isinstance(pct, bool) or not isinstance(pct, int | float):
            return None
        return _round(price_vnd * (1 + pct / 100))

    return {
        "stop_price_vnd": at("stop_loss_pct"),
        "trail_start_price_vnd": at("trail_after_pct"),
        "take_profit_price_vnd": at("take_profit_pct"),
        "sellable_at": sellable_at,
    }


def serialize_signal(s: StockSignal) -> dict:
    levels = None
    if s.side == "buy" and s.price_vnd and s.guard:
        levels = signal_levels(s.price_vnd, s.guard, s.sellable_at)
    return {
        "id": s.id,
        "bot_id": s.bot_id,
        "bot_name": s.bot_name,
        "symbol": s.symbol,
        "side": s.side,
        "shares": s.shares,
        "price_vnd": s.price_vnd,
        "amount_vnd": s.amount_vnd,
        "pnl_vnd": s.pnl_vnd,
        "reason": s.reason,
        "traded_at": s.traded_at,
        "status": s.status,
        "decided_at": s.decided_at,
        "trade_id": s.trade_id,
        "guard": s.guard,
        "levels": levels,
    }


def list_signals(
    session: Session,
    user: UserContext,
    status: str | None = None,
    limit: int = 50,
    symbol: str | None = None,
) -> list[dict]:
    stmt = select(StockSignal).where(StockSignal.user_id == user.user_id)
    if status and status != "all":
        if status not in SIGNAL_STATUSES:
            raise ValidationError(
                fields={"status": "Trạng thái là new, followed, skipped, expired hoặc all."}
            )
        stmt = stmt.where(StockSignal.status == status)
    if symbol:
        stmt = stmt.where(StockSignal.symbol == normalize_symbol(symbol))
    stmt = stmt.order_by(StockSignal.id.desc()).limit(max(1, min(limit, 200)))
    return [serialize_signal(s) for s in session.scalars(stmt)]


def count_new_signals(session: Session, user_id: int) -> int:
    return int(
        session.scalar(
            select(func.count(StockSignal.id)).where(
                StockSignal.user_id == user_id, StockSignal.status == "new"
            )
        )
        or 0
    )


def _open_signal(session: Session, user_id: int, signal_id: int) -> StockSignal:
    signal = session.scalar(
        select(StockSignal)
        .where(StockSignal.id == signal_id, StockSignal.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if signal is None:
        raise NotFoundError("Không tìm thấy tín hiệu này.")
    if signal.status == "followed":
        raise ConflictError("Tín hiệu này đã ghi là đã làm theo, không quyết lại được.")
    if signal.status == "skipped":
        raise ConflictError("Tín hiệu này đã ghi là bỏ qua, không quyết lại được.")
    return signal


def get_signal(session: Session, user: UserContext, signal_id: int) -> dict:
    signal = session.scalar(
        select(StockSignal).where(StockSignal.id == signal_id, StockSignal.user_id == user.user_id)
    )
    if signal is None:
        raise NotFoundError("Không tìm thấy tín hiệu này.")
    return serialize_signal(signal)


def follow_signal(session: Session, user: UserContext, signal_id: int, data: dict) -> dict:
    """Người dùng báo đã tự đặt lệnh theo tín hiệu: ghi một lệnh vào sổ thật (mã, chiều lấy từ tín hiệu; số cổ
    phiếu và giá là số người dùng khớp thật) rồi nối với tín hiệu. `data`: shares, price_vnd, fee_vnd, traded_at,
    note, create_alerts (mặc định true).

    Tín hiệu mua có `guard` và `create_alerts` bật: đặt luôn ba mốc canh giá theo luật giữ hàng của bot, tính
    trên giá khớp thật của người dùng (dừng lỗ, chốt lời, bám đỉnh), thay mốc đang có cùng loại của mã."""
    _lock_stock_account(session, user.user_id)
    signal = _open_signal(session, user.user_id, signal_id)
    create_alerts = data.get("create_alerts", True) is not False
    trade_data = {k: v for k, v in data.items() if k != "create_alerts"}
    trade = _insert_trade(
        session,
        user.user_id,
        {**trade_data, "symbol": signal.symbol, "side": signal.side},
        signal_id=signal.id,
    )
    signal.status, signal.decided_at, signal.trade_id = "followed", clock.now(), trade.id
    session.flush()
    alerts = []
    if create_alerts and signal.side == "buy" and signal.guard:
        alerts = _alerts_from_guard(session, user.user_id, signal, trade.price_vnd)
    return {
        "signal": serialize_signal(signal),
        "trade": serialize_trade(trade),
        "alerts": [serialize_alert(a) for a in alerts],
    }


def skip_signal(session: Session, user: UserContext, signal_id: int) -> dict:
    _lock_stock_account(session, user.user_id)
    signal = _open_signal(session, user.user_id, signal_id)
    signal.status, signal.decided_at = "skipped", clock.now()
    session.flush()
    return serialize_signal(signal)


def expire_old_signals(session: Session, now: datetime | None = None) -> int:
    """Tín hiệu còn `new` quá SIGNAL_EXPIRE_DAYS ngày thì chuyển `expired` (mọi người dùng)."""
    now = now or clock.now()
    expired = (StockSignal.status == "new", StockSignal.traded_at < now - timedelta(days=SIGNAL_EXPIRE_DAYS))
    # Account first, as in the tool paths. A busy account can wait until the next sweep.
    user_ids = list(
        session.scalars(
            select(User.id)
            .where(User.id.in_(select(StockSignal.user_id).where(*expired)))
            .order_by(User.id)
            .with_for_update(key_share=True, skip_locked=True)
        )
    )
    if not user_ids:
        return 0
    result = session.execute(
        update(StockSignal)
        .where(StockSignal.user_id.in_(user_ids), *expired)
        .values(status="expired")
    )
    return result.rowcount or 0


# ---------- Tin báo tín hiệu vào chat ----------


def _side_phrase(signal: StockSignal) -> str:
    return f"{SIDE_LABEL[signal.side]} {signal.symbol}"


def _local_time(at: datetime, tz: str) -> str:
    return clock.to_local(at, tz).strftime("%H:%M ngày %d/%m/%Y")


def _guard_line(signal: StockSignal, tz: str) -> str | None:
    """Dòng mốc bán của bot cho lệnh mua: giá cắt lỗ, mức bắt đầu bám đỉnh, mức chốt nửa, giờ hàng về."""
    guard = signal.guard or {}
    levels = signal_levels(signal.price_vnd, guard, signal.sellable_at) if signal.price_vnd else {}
    parts = []

    def piece(key: str, level_key: str, label: str) -> str | None:
        pct = guard.get(key)
        if isinstance(pct, bool) or not isinstance(pct, int | float):
            return None
        price = levels.get(level_key)
        where = f"{format_vnd(price)} ({_format_pct(pct, signed=True)})" if price else _format_pct(pct, True)
        return f"{label} {where}"

    stop = piece("stop_loss_pct", "stop_price_vnd", "cắt lỗ ở")
    if stop:
        parts.append(stop)
    trail = piece("trail_after_pct", "trail_start_price_vnd", "bắt đầu bám đỉnh từ")
    if trail:
        trailing = guard.get("trailing_pct")
        if isinstance(trailing, int | float) and not isinstance(trailing, bool):
            trail += f", rơi {_format_pct(trailing)} từ đỉnh thì bán"
        parts.append(trail)
    take = piece("take_profit_pct", "take_profit_price_vnd", "chốt nửa ở")
    if take:
        parts.append(take)
    days = guard.get("max_hold_days")
    if isinstance(days, int) and not isinstance(days, bool):
        parts.append(f"giữ tối đa {days} ngày")
    line = ("Mốc bán của bot: " + "; ".join(parts) + ".") if parts else ""
    if signal.sellable_at is not None:
        line = (line + " " if line else "") + f"Hàng về (T+2) lúc {_local_time(signal.sellable_at, tz)}."
    return line or None


def signal_message(signal: StockSignal, tz: str, held: int = 0) -> str:
    """Tin báo một tín hiệu, giọng trung tính: thuật lại lệnh của bot giả lập, không khuyên mua bán."""
    head = f"Bot {signal.bot_name} vừa {SIDE_LABEL[signal.side].upper()} "
    head += f"{signal.shares} cổ phiếu {signal.symbol}" if signal.shares else signal.symbol
    if signal.price_vnd:
        head += f" giá {format_vnd(signal.price_vnd)}"
    if signal.side == "buy":
        head += f", hết {format_vnd(signal.amount_vnd)}."
    else:
        head += f", thu {format_vnd(signal.amount_vnd)}"
        if signal.pnl_vnd is not None:
            word = "lãi" if signal.pnl_vnd >= 0 else "lỗ"
            head += f", {word} {format_vnd(abs(signal.pnl_vnd))}"
        head += "."
    paragraphs = [head]
    reason = " ".join((signal.reason or "").split())
    if reason:
        label = "Lý do của bot" if signal.side == "buy" else "Lý do bán của bot"
        paragraphs.append(f"{label}: {reason}")
    if signal.side == "buy":
        guard_line = _guard_line(signal, tz)
        if guard_line:
            paragraphs.append(guard_line)
    if held > 0:
        paragraphs.append(f"Sổ thật của đại ca đang giữ {held} cổ phiếu {signal.symbol}.")
    paragraphs.append(DISCLAIMER)
    return "\n\n".join(paragraphs)


def signal_actions(signal: StockSignal) -> list[dict]:
    """Ba nút trả lời (app gửi `value` thành một tin chat, có số tín hiệu để AI gọi đúng công cụ) và nút mở màn
    hình mã. `id` tự gắn vì tin này không đi qua vòng chat."""
    ref = f"tín hiệu chứng khoán số {signal.id} ({_side_phrase(signal)})"
    actions = [
        act.choices(
            f"Tín hiệu {_side_phrase(signal)}",
            [
                ("Đã làm theo", f"Tôi đã làm theo {ref}"),
                ("Bỏ qua", f"Bỏ qua {ref}"),
                (f"Hỏi thêm về {signal.symbol}", f"Cho tôi xem số liệu về mã {signal.symbol} ({ref})"),
            ],
        ),
        act.open_screen(f"Mở {signal.symbol}", SCREEN_SYMBOL, {"symbol": signal.symbol}),
    ]
    return [{"id": f"a{i + 1}", **a} for i, a in enumerate(actions)]


def _report_conversation(session: Session, user: UserContext) -> int:
    """Phiên chat riêng tên *Chứng khoán* nhận tin báo; id giữ ở cài đặt, người dùng xóa phiên thì mở phiên mới."""
    current = setting_service.get_value(session, user.user_id, SETTING_CONVERSATION)
    conversation_id = chat_service.open_report_conversation(
        session, user.user_id, user.timezone, CONVERSATION_TITLE, current
    )
    if conversation_id != current:
        setting_service.update(session, user.user_id, {SETTING_CONVERSATION: conversation_id})
    return conversation_id


def _notify_signal(session: Session, user: UserContext, signal: StockSignal, held: int) -> int:
    note = (
        f"(Hệ thống) Bot chứng khoán {signal.bot_name} vừa {_side_phrase(signal)}; đã lưu thành tín hiệu "
        f"chứng khoán số {signal.id} (signal_id={signal.id}), đang chờ người dùng quyết."
    )
    return chat_service.post_report(
        session,
        user.user_id,
        _report_conversation(session, user),
        note,
        signal_message(signal, user.timezone, held),
        signal_actions(signal),
        model=REPORT_MODEL,
    )


# ---------- Mốc canh giá ----------


def alert_trigger_price(alert: StockAlert) -> int | None:
    """Mức giá sẽ báo lúc này. Dừng lỗ, chốt lời: chính giá mốc. Bám đỉnh: đỉnh đã đạt giá bắt đầu bám thì là
    đỉnh trừ `trail_pct` phần trăm (làm tròn đồng), chưa đạt thì chưa có (None)."""
    if alert.kind != "trailing":
        return alert.price_vnd
    if alert.peak_price_vnd is None or alert.peak_price_vnd < alert.start_price_vnd:
        return None
    return _round(alert.peak_price_vnd * (1 - float(alert.trail_pct) / 100))


def apply_price(alert: StockAlert, price_vnd: int) -> bool:
    """Đưa giá mới vào một mốc đang canh: mốc bám đỉnh thì cập nhật đỉnh trước. Trả True nếu giá chạm mốc."""
    if alert.kind == "stop_loss":
        return price_vnd <= alert.price_vnd
    if alert.kind == "take_profit":
        return price_vnd >= alert.price_vnd
    if alert.peak_price_vnd is None or price_vnd > alert.peak_price_vnd:
        alert.peak_price_vnd = price_vnd
    trigger = alert_trigger_price(alert)
    return trigger is not None and price_vnd <= trigger


def serialize_alert(a: StockAlert) -> dict:
    return {
        "id": a.id,
        "symbol": a.symbol,
        "kind": a.kind,
        "price_vnd": a.price_vnd,
        "start_price_vnd": a.start_price_vnd,
        "trail_pct": float(a.trail_pct) if a.trail_pct is not None else None,
        "peak_price_vnd": a.peak_price_vnd,
        "trigger_price_vnd": alert_trigger_price(a),
        "status": a.status,
        "triggered_at": a.triggered_at,
        "triggered_price_vnd": a.triggered_price_vnd,
        "signal_id": a.signal_id,
        "note": a.note,
        "created_at": a.created_at,
    }


def active_alerts_by_symbol(
    session: Session, user_id: int, symbol: str | None = None
) -> dict[str, list[dict]]:
    """Mốc đang canh gom theo mã, trong mỗi mã xếp dừng lỗ, chốt lời, bám đỉnh."""
    stmt = select(StockAlert).where(StockAlert.user_id == user_id, StockAlert.status == "active")
    if symbol:
        stmt = stmt.where(StockAlert.symbol == symbol)
    out: dict[str, list[dict]] = {}
    for alert in sorted(session.scalars(stmt), key=lambda a: (a.symbol, ALERT_KINDS.index(a.kind))):
        out.setdefault(alert.symbol, []).append(serialize_alert(alert))
    return out


def count_active_alerts(session: Session, user_id: int) -> int:
    return int(
        session.scalar(
            select(func.count(StockAlert.id)).where(
                StockAlert.user_id == user_id, StockAlert.status == "active"
            )
        )
        or 0
    )


def list_alerts(
    session: Session,
    user: UserContext,
    status: str | None = "active",
    symbol: str | None = None,
    limit: int = 100,
) -> list[dict]:
    """Mốc canh giá, mới nhất trước (mốc đã chạm xếp theo lúc chạm). `status` None là `active`."""
    status = status or "active"
    stmt = select(StockAlert).where(StockAlert.user_id == user.user_id)
    if status != "all":
        if status not in ALERT_STATUSES:
            raise ValidationError(fields={"status": "Trạng thái là active, triggered, cancelled hoặc all."})
        stmt = stmt.where(StockAlert.status == status)
    if symbol:
        stmt = stmt.where(StockAlert.symbol == normalize_symbol(symbol))
    stmt = stmt.order_by(
        func.coalesce(StockAlert.triggered_at, StockAlert.created_at).desc(), StockAlert.id.desc()
    ).limit(max(1, min(limit, 200)))
    return [serialize_alert(a) for a in session.scalars(stmt)]


def _cancel_active_alerts(session: Session, user_id: int, symbol: str, kind: str | None = None) -> int:
    stmt = update(StockAlert).where(
        StockAlert.user_id == user_id, StockAlert.symbol == symbol, StockAlert.status == "active"
    )
    if kind:
        stmt = stmt.where(StockAlert.kind == kind)
    return session.execute(stmt.values(status="cancelled")).rowcount or 0


def _put_alert(session: Session, user_id: int, symbol: str, kind: str, **values) -> StockAlert:
    """Đặt một mốc đã kiểm xong: mốc đang canh cùng mã cùng loại thành `cancelled` rồi mới thêm mốc mới."""
    _cancel_active_alerts(session, user_id, symbol, kind)
    alert = StockAlert(user_id=user_id, symbol=symbol, kind=kind, status="active", **values)
    session.add(alert)
    session.flush()
    return alert


def _price_field(value, field: str, label: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 < value <= MAX_PRICE_VND:
        raise ValidationError(fields={field: f"{label} là số đồng nguyên dương."})
    return value


def _trail_pct_ok(value) -> bool:
    return (
        not isinstance(value, bool)
        and isinstance(value, int | float)
        and TRAIL_PCT_MIN <= value <= TRAIL_PCT_MAX
    )


def _fresh_alert_price(row: dict, now: float) -> int | None:
    price_at = row.get("price_at")
    if isinstance(price_at, bool) or not isinstance(price_at, int | float):
        return None
    if not 0 <= now - price_at < ALERT_PRICE_MAX_AGE_SECONDS:
        return None
    price = row.get("price")
    if isinstance(price, bool) or not isinstance(price, int | float) or not 0 < price <= MAX_PRICE_VND:
        return None
    return _round(price) or None


def create_alert(session: Session, user: UserContext, data: dict) -> dict:
    """Người dùng đặt một mốc canh giá. `data`: symbol, kind, price_vnd (dừng lỗ, chốt lời), start_price_vnd và
    trail_pct (bám đỉnh), note. Mã phải thuộc rổ của cổng số liệu (không thì không có giá để canh); đặt được cả
    khi chưa giữ mã. Mốc đang canh cùng mã cùng loại bị thay. Cổng hỏng thì ném lỗi của cổng, chưa đặt gì."""
    symbol = normalize_symbol(data.get("symbol") or "")
    kind = data.get("kind")
    if kind not in ALERT_KINDS:
        raise ValidationError(
            fields={
                "kind": "Loại mốc là stop_loss (dừng lỗ), take_profit (chốt lời) hoặc trailing (bám đỉnh)."
            }
        )
    values: dict = {"note": _clean_note(data.get("note"))}
    if kind == "trailing":
        values["start_price_vnd"] = _price_field(
            data.get("start_price_vnd"), "start_price_vnd", "Giá bắt đầu bám"
        )
        if not _trail_pct_ok(data.get("trail_pct")):
            raise ValidationError(
                fields={"trail_pct": f"Mức rơi từ đỉnh từ {TRAIL_PCT_MIN} tới {TRAIL_PCT_MAX} phần trăm."}
            )
        values["trail_pct"] = round(float(data["trail_pct"]), 2)
    else:
        values["price_vnd"] = _price_field(data.get("price_vnd"), "price_vnd", f"Giá {ALERT_LABEL[kind]}")
    row = _board_index(client.fetch_overview().get("board")).get(symbol)
    if row is None:
        raise ValidationError(
            f"Mã {symbol} không thuộc rổ cổ phiếu của cổng số liệu nên không có giá để canh.",
            fields={"symbol": "Mã không thuộc rổ cổ phiếu đang theo dõi."},
        )
    _lock_stock_account(session, user.user_id)
    if kind == "trailing":
        values["peak_price_vnd"] = _fresh_alert_price(row, clock.now().timestamp())
    return serialize_alert(_put_alert(session, user.user_id, symbol, kind, **values))


def _alerts_from_guard(
    session: Session, user_id: int, signal: StockSignal, price_vnd: int
) -> list[StockAlert]:
    """Ba mốc theo luật giữ hàng của bot, tính trên giá khớp thật của người dùng, làm tròn đồng. Thiếu phần trăm
    nào trong `guard` (hoặc mức rơi ngoài khoảng cho phép) thì bỏ mốc đó. Đỉnh của mốc bám đỉnh để job điền."""
    guard = signal.guard or {}

    def level(key: str) -> int | None:
        pct = guard.get(key)
        if isinstance(pct, bool) or not isinstance(pct, int | float):
            return None
        price = _round(price_vnd * (1 + pct / 100))
        return price if 0 < price <= MAX_PRICE_VND else None

    alerts = []
    for kind, key in (("stop_loss", "stop_loss_pct"), ("take_profit", "take_profit_pct")):
        price = level(key)
        if price is not None:
            alerts.append(
                _put_alert(session, user_id, signal.symbol, kind, price_vnd=price, signal_id=signal.id)
            )
    start, trail_pct = level("trail_after_pct"), guard.get("trailing_pct")
    if start is not None and _trail_pct_ok(trail_pct):
        alerts.append(
            _put_alert(
                session,
                user_id,
                signal.symbol,
                "trailing",
                start_price_vnd=start,
                trail_pct=round(float(trail_pct), 2),
                signal_id=signal.id,
            )
        )
    return alerts


def _get_alert(session: Session, user_id: int, alert_id: int) -> StockAlert:
    alert = session.scalar(select(StockAlert).where(StockAlert.id == alert_id, StockAlert.user_id == user_id))
    if alert is None:
        raise NotFoundError("Không tìm thấy mốc canh giá này.")
    return alert


def get_alert(session: Session, user: UserContext, alert_id: int) -> dict:
    return serialize_alert(_get_alert(session, user.user_id, alert_id))


def delete_alert(session: Session, user: UserContext, alert_id: int) -> int:
    """Xóa hẳn một mốc. Với mốc đang canh đây là hủy; mốc đã chạm hoặc đã hủy thì là xóa khỏi lịch sử."""
    _lock_stock_account(session, user.user_id)
    alert = _get_alert(session, user.user_id, alert_id)
    session.delete(alert)
    session.flush()
    return alert_id


def alert_message(alert: StockAlert, price_vnd: int, holding: dict | None) -> str:
    """Tin báo một mốc vừa chạm: chỉ thuật lại mốc người dùng đã đặt và giá, không khuyên bán."""
    label = ALERT_LABEL[alert.kind]
    if alert.kind == "trailing":
        head = (
            f"{alert.symbol} vừa chạm mốc {label} đại ca đã đặt: đỉnh {format_vnd(alert.peak_price_vnd)}, rơi "
            f"{_format_pct(float(alert.trail_pct))} là {format_vnd(alert_trigger_price(alert))}; giá hiện tại "
            f"{format_vnd(price_vnd)}."
        )
    else:
        head = (
            f"{alert.symbol} vừa chạm mốc {label} {format_vnd(alert.price_vnd)} đại ca đã đặt: giá hiện tại "
            f"{format_vnd(price_vnd)}."
        )
    paragraphs = [head]
    if holding is not None:
        line = (
            f"Sổ thật của đại ca đang giữ {holding['shares']} cổ phiếu {alert.symbol}, giá vốn "
            f"{format_vnd(holding['avg_price_vnd'])}"
        )
        if holding["pnl_vnd"] is not None:
            word = "tạm lãi" if holding["pnl_vnd"] >= 0 else "tạm lỗ"
            line += f", {word} {format_vnd(abs(holding['pnl_vnd']))}"
            if holding["pnl_pct"] is not None:
                line += f" ({_format_pct(holding['pnl_pct'], signed=True)})"
        paragraphs.append(line + ".")
        paragraphs.append("Trợ lý chỉ báo, không đặt lệnh. Nếu đại ca đã bán thì bấm Đã bán để ghi sổ.")
    else:
        paragraphs.append("Trợ lý chỉ báo, không đặt lệnh.")
    return "\n\n".join(paragraphs)


def alert_actions(alert: StockAlert, held: bool) -> list[dict]:
    """Nút trả lời (app gửi `value` thành một tin chat, có số mốc) và nút mở màn hình mã. Đang giữ mã thì có đủ
    ba nút Đã bán, Giữ tiếp, Hỏi thêm; mốc của mã chưa giữ thì chỉ còn Hỏi thêm."""
    symbol, ref = alert.symbol, f"mốc canh giá số {alert.id}"
    options = [(f"Hỏi thêm về {symbol}", f"Cho tôi xem số liệu về mã {symbol} ({ref})")]
    if held:
        options = [
            ("Đã bán", f"Tôi đã bán {symbol} theo {ref}"),
            ("Giữ tiếp", f"Tôi giữ tiếp {symbol}, bỏ qua {ref}"),
            *options,
        ]
    actions = [
        act.choices(f"Mốc {ALERT_LABEL[alert.kind]} {symbol}", options),
        act.open_screen(f"Mở {symbol}", SCREEN_SYMBOL, {"symbol": symbol}),
    ]
    return [{"id": f"a{i + 1}", **a} for i, a in enumerate(actions)]


def _notify_alert(
    session: Session, user: UserContext, alert: StockAlert, price_vnd: int, holding: dict | None
) -> int:
    note = (
        f"(Hệ thống) Mốc canh giá số {alert.id} (alert_id={alert.id}, {ALERT_LABEL[alert.kind]}) của mã "
        f"{alert.symbol} do người dùng đặt vừa chạm ở giá {format_vnd(price_vnd)}. Trợ lý chỉ báo, không đặt lệnh, "
        "không khuyên bán. Người dùng nói đã bán thì hỏi số cổ phiếu và giá khớp thật rồi ghi bằng "
        "record_stock_trade; nói giữ tiếp thì không cần ghi gì."
    )
    return chat_service.post_report(
        session,
        user.user_id,
        _report_conversation(session, user),
        note,
        alert_message(alert, price_vnd, holding),
        alert_actions(alert, holding is not None),
        model=ALERT_MODEL,
    )


def check_alerts(session: Session, user: UserContext, board: list[dict]) -> dict:
    """So các mốc đang canh của một người với bảng giá của cổng: cập nhật đỉnh của mốc bám đỉnh, mốc nào chạm
    thì thành `triggered` (ghi lúc chạm, giá lúc chạm) và báo một tin vào phiên Chứng khoán. Mốc đã chạm không
    còn `active` nên không báo lặp; mã không có giá trên bảng thì bỏ qua. Người gọi commit.
    Trả `{checked, triggered}`."""
    _lock_stock_account(session, user.user_id)
    index = _board_index(board)
    alerts = list(
        session.scalars(
            select(StockAlert)
            .where(StockAlert.user_id == user.user_id, StockAlert.status == "active")
            .order_by(StockAlert.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    positions: dict[str, Position] | None = None
    now = clock.now()
    now_ts = now.timestamp()
    checked = triggered = 0
    for alert in alerts:
        row = index.get(alert.symbol) or {}
        price = _fresh_alert_price(row, now_ts)
        if price is None:
            continue
        checked += 1
        if not apply_price(alert, price):
            continue
        alert.status, alert.triggered_at, alert.triggered_price_vnd = "triggered", now, price
        session.flush()
        if positions is None:
            positions = replay(_ledger_rows(session, user.user_id)).positions
        pos = positions.get(alert.symbol)
        holding = _holding(alert.symbol, pos, price, row.get("name")) if pos and pos.shares > 0 else None
        _notify_alert(session, user, alert, price, holding)
        triggered += 1
    session.flush()
    return {"checked": checked, "triggered": triggered}


def users_with_active_alerts(session: Session) -> list[int]:
    """Người dùng còn mốc đang canh (job chỉ gọi cổng số liệu khi danh sách này không rỗng)."""
    return list(
        session.scalars(
            select(StockAlert.user_id)
            .where(StockAlert.status == "active")
            .distinct()
            .order_by(StockAlert.user_id)
        )
    )


# ---------- Đồng bộ tín hiệu từ cổng ----------


def _signal_values(trade: dict) -> dict | None:
    """Một lệnh của cổng thành các cột của tín hiệu; lệnh thiếu trường cốt lõi thì bỏ (None)."""
    feed_id, side = trade.get("id"), trade.get("side")
    symbol = str(trade.get("symbol") or "").strip().upper()
    traded_at = from_epoch(trade.get("ts"))
    if isinstance(feed_id, bool) or not isinstance(feed_id, int) or side not in ("buy", "sell"):
        return None
    if not SYMBOL_RE.match(symbol) or traded_at is None:
        return None
    shares, price = to_int(trade.get("shares")), to_int(trade.get("price"))
    guard = trade.get("guard")
    bot_id = str(trade.get("bot_id") or "")[:80]
    return {
        "feed_trade_id": feed_id,
        "bot_id": bot_id,
        "bot_name": str(trade.get("bot") or bot_id)[:120],
        "symbol": symbol,
        "side": side,
        "shares": shares if shares and shares > 0 else None,
        "price_vnd": price if price and price > 0 else None,
        "amount_vnd": to_int(trade.get("amount")) or 0,
        "pnl_vnd": to_int(trade.get("pnl")) if side == "sell" else None,
        "reason": str(trade.get("reason") or "")[:2000],
        "traded_at": traded_at,
        "sellable_at": from_epoch(trade.get("sellable_at")) if side == "buy" else None,
        "guard": {k: guard.get(k) for k in GUARD_KEYS} if isinstance(guard, dict) else None,
    }


def sync_signals(session: Session, user: UserContext) -> dict:
    """Đọc lệnh mới của các bot (id lớn hơn `feed_trade_id` lớn nhất đã có) rồi lưu thành tín hiệu.

    Lần đầu của một người (chưa có tín hiệu nào): lệnh cũ nhập ở trạng thái `expired`, không báo. Từ lần sau lệnh
    mới là `new`; chỉ bot nằm trong cài đặt `stock.notify_bots` mới báo vào chat, bot khác vẫn lưu. Lệnh đã quá
    hạn SIGNAL_EXPIRE_DAYS (worker nghỉ lâu) cũng nhập thẳng `expired`. Khóa duy nhất (user_id, feed_trade_id)
    chặn dòng trùng khi cổng trả lại lệnh đã có.

    Trả `{saved, notified}`. Người gọi commit; cổng hỏng giữa chừng thì ném StockFeedUnavailable, người gọi
    rollback và lần sau đọc lại từ lệnh lớn nhất đã lưu.
    """
    user_id = user.user_id
    last_id, count = session.execute(
        select(func.max(StockSignal.feed_trade_id), func.count(StockSignal.id)).where(
            StockSignal.user_id == user_id
        )
    ).one()
    first_sync = count == 0
    now = clock.now()
    stale_before = now - timedelta(days=SIGNAL_EXPIRE_DAYS)
    old_before = now - timedelta(minutes=FIRST_SYNC_FRESH_MINUTES)
    notify_bots = set(setting_service.get_value(session, user_id, SETTING_NOTIFY_BOTS) or [])
    held: dict[str, int] | None = None
    after = int(last_id or 0)
    saved = notified = 0
    for _ in range(SYNC_MAX_PAGES):
        trades = client.fetch_trades(after, client.TRADES_PAGE)
        page_max = after
        for trade in trades:
            values = _signal_values(trade) if isinstance(trade, dict) else None
            if values is None:
                log.warning("Bỏ một lệnh của cổng chứng khoán vì thiếu trường")
                continue
            page_max = max(page_max, values["feed_trade_id"])
            traded_at = values["traded_at"]
            expired = traded_at < stale_before or (first_sync and traded_at < old_before)
            signal_id = session.scalar(
                insert(StockSignal)
                .values(user_id=user_id, status="expired" if expired else "new", **values)
                .on_conflict_do_nothing(index_elements=["user_id", "feed_trade_id"])
                .returning(StockSignal.id)
            )
            if signal_id is None:  # đã có từ lần trước
                continue
            saved += 1
            if expired or values["bot_id"] not in notify_bots:
                continue
            if held is None:
                held = held_shares(session, user_id)
            signal = session.get(StockSignal, signal_id)
            _notify_signal(session, user, signal, held.get(signal.symbol, 0))
            notified += 1
        if len(trades) < client.TRADES_PAGE or page_max <= after:
            break
        after = page_max
    session.flush()
    return {"saved": saved, "notified": notified}


# ---------- Thẻ màn hình: ghép cổng số liệu với sổ thật ----------


def _card(build) -> dict:
    """Thẻ `{status, message, data}`: `disabled` khi chưa nối cổng, `error` khi cổng hỏng hoặc mã ngoài rổ."""
    try:
        return {"status": "ok", "message": None, "data": build()}
    except client.StockFeedNotConnected as exc:
        return {"status": "disabled", "message": exc.message, "data": None}
    except (client.StockFeedUnavailable, client.StockSymbolUnknown) as exc:
        return {"status": "error", "message": exc.message, "data": None}


def overview_card(session: Session, user: UserContext) -> dict:
    """Màn chính: chỉ số, phiên, các bot, bảng giá (thêm `held_shares` số cổ phiếu thật đang giữ), danh mục thật,
    số tín hiệu mới và số mốc canh giá đang canh. Số của bot giữ nguyên dạng cổng trả (tiền đồng, thời gian giây
    epoch)."""

    def build() -> dict:
        raw = client.fetch_overview()
        board = raw.get("board") or []
        portfolio = build_portfolio(session, user.user_id, board)
        held = {h["symbol"]: h["shares"] for h in portfolio["holdings"]}
        return {
            "index": raw.get("index"),
            "session": raw.get("session"),
            "bots": raw.get("bots") or [],
            # Tổng hợp mọi bot (số bot, tổng tài sản, tiền mặt, lời lỗ) và đường VN-Index để so sánh: cho thẻ Tổng quan.
            "totals": raw.get("totals"),
            "benchmark": raw.get("benchmark"),
            "board": [{**row, "held_shares": held.get(row.get("symbol"), 0)} for row in board],
            "portfolio": portfolio,
            "new_signals": count_new_signals(session, user.user_id),
            "active_alerts": count_active_alerts(session, user.user_id),
        }

    return _card(build)


def crypto_card() -> dict:
    """Màn Tiền ảo: nguyên số liệu cổng trả về các bot tiền ảo giả lập (tổng hợp, lệnh đang giữ, lệnh gần đây, luồng
    việc trực tiếp của các agent). Chỉ để xem: trợ lý không có sổ thật, tín hiệu hay mốc canh giá cho tiền ảo."""
    return _card(client.fetch_crypto_overview)


def my_holding(session: Session, user_id: int, symbol: str, price, name: str | None) -> dict | None:
    pos = replay(_ledger_rows(session, user_id)).positions.get(symbol)
    if pos is None or pos.shares <= 0:
        return None
    alerts = active_alerts_by_symbol(session, user_id, symbol).get(symbol)
    return _holding(symbol, pos, to_int(price), name, alerts)


def symbol_card(session: Session, user: UserContext, symbol: str) -> dict:
    """Màn một mã: nguyên hồ sơ của cổng, thêm `my` (phần đang giữ thật, null nếu không giữ), `signals`
    (10 tín hiệu gần nhất của mã) và `alerts` (mốc canh giá đang canh của mã, kể cả khi chưa giữ)."""
    symbol = normalize_symbol(symbol)

    def build() -> dict:
        raw = client.fetch_symbol(symbol)
        return {
            **raw,
            "my": my_holding(session, user.user_id, symbol, raw.get("price"), raw.get("name")),
            "signals": list_signals(session, user, status="all", limit=10, symbol=symbol),
            "alerts": active_alerts_by_symbol(session, user.user_id, symbol).get(symbol, []),
        }

    return _card(build)
