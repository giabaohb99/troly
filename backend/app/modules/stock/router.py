"""API màn Chứng khoán. Chỉ chủ tài khoản gọi được (`core.accounts.OWNER_ONLY_PREFIXES`).

`/stock/overview` và `/stock/symbols/{symbol}` luôn 200 kèm thẻ `{status: ok|disabled|error, message, data}` để màn
hình không chết khi dịch vụ bot giả lập hỏng. Các đường còn lại là sổ thật, tín hiệu và mốc canh giá trong DB
của trợ lý. Mốc canh giá chỉ để trợ lý báo khi giá chạm, không đặt lệnh.
"""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.context import UserContext
from app.core.db import get_session
from app.core.errors import ok
from app.modules.stock import service

router = APIRouter()

Side = Literal["buy", "sell"]
SignalFilter = Literal["new", "followed", "skipped", "expired", "all"]
AlertFilter = Literal["active", "triggered", "cancelled", "all"]


class FillIn(BaseModel):
    """Phần chung của một lệnh đã khớp: số cổ phiếu, giá, phí, lúc khớp, ghi chú."""

    model_config = ConfigDict(extra="forbid")
    shares: int = Field(gt=0, le=service.MAX_SHARES)
    price_vnd: int = Field(gt=0, le=service.MAX_PRICE_VND)
    fee_vnd: int | None = Field(default=None, ge=0, le=service.MAX_AMOUNT_VND)
    traded_at: AwareDatetime | None = None
    note: str | None = Field(default=None, max_length=service.NOTE_MAX)


class FollowIn(FillIn):
    # Tín hiệu mua có mốc bán của bot: đặt luôn ba mốc canh giá tính trên giá khớp thật.
    create_alerts: bool = True


class TradeIn(FillIn):
    symbol: str = Field(min_length=2, max_length=10)
    side: Side


class AlertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=2, max_length=10)
    kind: Literal["stop_loss", "take_profit", "trailing"]
    price_vnd: int | None = Field(default=None, gt=0, le=service.MAX_PRICE_VND)
    start_price_vnd: int | None = Field(default=None, gt=0, le=service.MAX_PRICE_VND)
    trail_pct: float | None = None
    note: str | None = Field(default=None, max_length=service.NOTE_MAX)


class CashIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["deposit", "withdraw"]
    amount_vnd: int = Field(gt=0, le=service.MAX_AMOUNT_VND)
    happened_at: AwareDatetime | None = None
    note: str | None = Field(default=None, max_length=service.NOTE_MAX)


@router.get("/stock/overview")
def get_overview(
    user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.overview_card(session, user))


@router.get("/stock/crypto/overview")
def get_crypto_overview(user: UserContext = Depends(get_current_user)) -> dict:
    return ok(service.crypto_card())


@router.get("/stock/symbols/{symbol}")
def get_symbol(
    symbol: str, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.symbol_card(session, user, symbol))


@router.get("/stock/signals")
def list_signals(
    status: SignalFilter = "all",
    limit: int = Query(default=50, ge=1, le=200),
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok({"items": service.list_signals(session, user, status=status, limit=limit)})


@router.post("/stock/signals/{signal_id}/follow")
def follow_signal(
    signal_id: int,
    body: FollowIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.follow_signal(session, user, signal_id, body.model_dump()))


@router.post("/stock/signals/{signal_id}/skip")
def skip_signal(
    signal_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.skip_signal(session, user, signal_id))


@router.get("/stock/alerts")
def list_alerts(
    status: AlertFilter = "active",
    symbol: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(
        {"items": service.list_alerts(session, user, status=status, symbol=symbol or None, limit=limit)}
    )


@router.post("/stock/alerts", status_code=201)
def create_alert(
    body: AlertIn, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.create_alert(session, user, body.model_dump()))


@router.delete("/stock/alerts/{alert_id}")
def delete_alert(
    alert_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"deleted": service.delete_alert(session, user, alert_id)})


@router.get("/stock/portfolio")
def get_portfolio(
    user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.get_portfolio(session, user))


@router.get("/stock/trades")
def list_trades(
    limit: int = Query(default=100, ge=1, le=500),
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok({"items": service.list_trades(session, user, limit=limit)})


@router.post("/stock/trades", status_code=201)
def create_trade(
    body: TradeIn, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.create_trade(session, user, body.model_dump()))


@router.delete("/stock/trades/{trade_id}")
def delete_trade(
    trade_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"deleted": service.delete_trade(session, user, trade_id)})


@router.get("/stock/cash")
def list_cash(user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)) -> dict:
    return ok({"items": service.list_cash(session, user)})


@router.post("/stock/cash", status_code=201)
def create_cash(
    body: CashIn, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.create_cash(session, user, body.model_dump()))


@router.delete("/stock/cash/{cash_id}")
def delete_cash(
    cash_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"deleted": service.delete_cash(session, user, cash_id)})
