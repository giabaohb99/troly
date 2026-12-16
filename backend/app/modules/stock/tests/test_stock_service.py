"""Luật sổ thật của Chứng khoán: phí mặc định, bán quá số giữ, giá vốn bình quân, tiền mặt, danh mục, mốc bán."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

import pytest
from sqlalchemy import func, select, text

from app.ai.schemas import ToolContext
from app.core.context import UserContext
from app.core.db import open_session
from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.core.models import User
from app.modules.stock import service, tools
from app.modules.stock.models import StockSignal
from app.modules.stock.tests.feed_fake import GUARD, NOW, OVERVIEW

BOARD = OVERVIEW["board"]


def _trade(db, user, side, shares, price, days_ago=0, symbol="FPT", **more):
    data = {"symbol": symbol, "side": side, "shares": shares, "price_vnd": price, **more}
    if days_ago:
        data["traded_at"] = NOW - timedelta(days=days_ago)
    return service.create_trade(db, user, data)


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


def test_default_fee_buy_and_sell_rounds_to_dong():
    assert service.default_fee("buy", 19, 156981) == 4474  # 0,15% của 2.982.639
    assert service.default_fee("sell", 19, 156981) == 7457  # 0,25%: phí 0,15% cộng thuế 0,1%
    assert service.default_fee("buy", 100, 100000) == 15000
    assert service.default_fee("sell", 1, 100) == 0


@pytest.mark.parametrize("skip_first", [False, True], ids=["concurrent-sells", "chat-skip-then-sell"])
def test_manual_and_signal_sells_share_the_same_account_lock(migrated, frozen_clock, skip_first):
    # Independent transactions must see the same committed starting position.
    with open_session() as seed, seed.begin():
        owner = User(name="Stock ledger test", username=f"stock_{uuid4().hex}", password_hash="!", role="owner")
        seed.add(owner)
        seed.flush()
        user = UserContext(user_id=owner.id, timezone="Asia/Ho_Chi_Minh")
        _trade(seed, user, "buy", 100, 100000)
        signal_id = _signal(seed, user, symbol="FPT", side="sell").id

    started = Event()
    worker_pid = None

    def follow_sell():
        nonlocal worker_pid
        with open_session() as second, second.begin():
            second.execute(text("SET LOCAL lock_timeout = '10s'"))
            worker_pid = second.scalar(select(func.pg_backend_pid()))
            started.set()
            return service.follow_signal(second, user, signal_id, {"shares": 60, "price_vnd": 101000})

    try:
        with ThreadPoolExecutor(max_workers=1) as pool, open_session() as first:
            with first.begin():
                first.execute(text("SET LOCAL lock_timeout = '10s'"))
                ctx = ToolContext(session=first, user=user, conversation_id=None, now=frozen_clock)
                if skip_first:
                    # Chat releases each tool's savepoint and commits only after the whole batch.
                    with first.begin_nested():
                        tools.run_decide_signal(
                            ctx,
                            tools.DecideSignalInput(
                                signal_id=signal_id, decision="skipped", shares=None, price_vnd=None,
                                fee_vnd=None, traded_at=None, note=None, create_alerts=None,
                            ),
                        )
                else:
                    _trade(first, user, "sell", 60, 101000)
                competing = pool.submit(follow_sell)
                assert started.wait(timeout=5)
                deadline = monotonic() + 5
                while not first.scalar(select(func.pg_blocking_pids(worker_pid))):
                    assert not competing.done(), "Second sale completed before the first transaction committed"
                    assert monotonic() < deadline, "Second sale did not wait for the account lock"
                    sleep(0.02)
                if skip_first:
                    with first.begin_nested():
                        tools.run_record_trade(
                            ctx,
                            tools.RecordTradeInput(
                                symbol="FPT", side="sell", shares=60, price_vnd=101000,
                                fee_vnd=None, traded_at=None, note=None,
                            ),
                        )

            error, message = (ConflictError, "bỏ qua") if skip_first else (ValidationError, "40")
            with pytest.raises(error, match=message):
                competing.result(timeout=5)
            assert service.held_shares(first, user.user_id) == {"FPT": 40}
            assert service.get_signal(first, user, signal_id)["status"] == ("skipped" if skip_first else "new")
    finally:
        with open_session() as cleanup, cleanup.begin():
            cleanup.delete(cleanup.get(User, user.user_id))


def test_trade_uses_default_fee_unless_given(db, user, frozen_clock):
    bought = _trade(db, user, "buy", 100, 100000)
    assert (bought["fee_vnd"], bought["traded_at"], bought["signal_id"]) == (15000, NOW, None)
    assert _trade(db, user, "buy", 100, 100000, fee_vnd=0)["fee_vnd"] == 0
    assert _trade(db, user, "sell", 50, 130000)["fee_vnd"] == 16250
    lower = service.create_trade(db, user, {"symbol": " fpt ", "side": "buy", "shares": 1, "price_vnd": 1000})
    assert lower["symbol"] == "FPT"


def test_average_cost_cash_and_portfolio(db, user, frozen_clock):
    service.create_cash(db, user, {"kind": "deposit", "amount_vnd": 30_000_000})
    service.create_cash(db, user, {"kind": "withdraw", "amount_vnd": 2_000_000})
    _trade(db, user, "buy", 100, 100000, days_ago=3)  # phí 15.000
    _trade(db, user, "buy", 100, 120000, days_ago=2)  # phí 18.000
    _trade(db, user, "sell", 50, 130000, days_ago=1)  # phí và thuế 16.250

    p = service.build_portfolio(db, user.user_id, BOARD)
    assert p["deposited_vnd"] == 28_000_000
    # 28.000.000 - 10.015.000 - 12.018.000 + (6.500.000 - 16.250)
    assert p["cash_vnd"] == 12_450_750
    [fpt] = p["holdings"]
    assert fpt == {
        "symbol": "FPT",
        "name": "FPT",
        "shares": 150,
        "avg_price_vnd": 110165,  # (10.015.000 + 12.018.000) / 200, gồm phí mua
        "cost_vnd": 16_524_750,
        "price_vnd": 125000,
        "value_vnd": 18_750_000,
        "pnl_vnd": 2_225_250,
        "pnl_pct": 13.47,
        "alerts": [],
    }
    assert p["realized_pnl_vnd"] == 975_500  # 6.500.000 - 16.250 - 50 x 110.165
    assert (p["holdings_value_vnd"], p["total_value_vnd"]) == (18_750_000, 31_200_750)
    assert (p["pnl_vnd"], p["pnl_pct"], p["prices_ok"]) == (3_200_750, 11.43, True)


def test_portfolio_without_prices_keeps_cash_and_cost(db, user, frozen_clock):
    service.create_cash(db, user, {"kind": "deposit", "amount_vnd": 20_000_000})
    _trade(db, user, "buy", 100, 100000)
    p = service.build_portfolio(db, user.user_id, None)  # cổng số liệu hỏng
    assert p["prices_ok"] is False and p["cash_vnd"] == 9_985_000
    assert (p["holdings_value_vnd"], p["total_value_vnd"], p["pnl_vnd"], p["pnl_pct"]) == (
        None,
        None,
        None,
        None,
    )
    [fpt] = p["holdings"]
    assert (fpt["cost_vnd"], fpt["price_vnd"], fpt["value_vnd"], fpt["pnl_vnd"]) == (
        10_015_000,
        None,
        None,
        None,
    )

    # Mã ngoài rổ cổ phiếu không có giá trên bảng: cũng không cộng được tổng.
    _trade(db, user, "buy", 10, 50000, symbol="XYZ")
    assert service.build_portfolio(db, user.user_id, BOARD)["prices_ok"] is False


def test_empty_portfolio_is_all_zero(db, user):
    p = service.build_portfolio(db, user.user_id, BOARD)
    assert (p["deposited_vnd"], p["cash_vnd"], p["holdings"], p["total_value_vnd"]) == (0, 0, [], 0)
    assert (p["pnl_vnd"], p["pnl_pct"], p["realized_pnl_vnd"], p["prices_ok"]) == (0, None, 0, True)


def test_selling_everything_clears_holding_and_cost(db, user, frozen_clock):
    _trade(db, user, "buy", 100, 100000, days_ago=2, fee_vnd=15001)
    _trade(db, user, "sell", 30, 110000, days_ago=1, fee_vnd=0)
    _trade(db, user, "sell", 70, 110000, fee_vnd=0)
    p = service.build_portfolio(db, user.user_id, BOARD)
    assert p["holdings"] == [] and service.held_shares(db, user.user_id) == {}
    assert p["realized_pnl_vnd"] == 11_000_000 - 10_015_001  # không lệch đồng nào do làm tròn


def test_cannot_sell_more_than_held(db, user, frozen_clock):
    with pytest.raises(ValidationError) as err:
        _trade(db, user, "sell", 10, 100000)
    assert "chỉ đang giữ 0" in err.value.message

    _trade(db, user, "buy", 100, 100000, days_ago=1)
    with pytest.raises(ValidationError) as err:
        _trade(db, user, "sell", 101, 100000)
    assert "Không ghi bán 101 cổ phiếu FPT" in err.value.message and "100" in err.value.fields["shares"]
    # Bán lùi ngày về trước lúc mua cũng là bán khống.
    with pytest.raises(ValidationError):
        _trade(db, user, "sell", 50, 100000, days_ago=2)
    assert _trade(db, user, "sell", 100, 100000)["shares"] == 100


@pytest.mark.parametrize(
    "data",
    [
        {"symbol": "FPT", "side": "buy", "shares": 0, "price_vnd": 1000},
        {"symbol": "FPT", "side": "buy", "shares": 1.5, "price_vnd": 1000},
        {"symbol": "FPT", "side": "buy", "shares": 10, "price_vnd": 0},
        {"symbol": "FPT", "side": "buy", "shares": 10, "price_vnd": 1000, "fee_vnd": -1},
        {"symbol": "FPT", "side": "hold", "shares": 10, "price_vnd": 1000},
        {"symbol": "mã dài quá cỡ", "side": "buy", "shares": 10, "price_vnd": 1000},
        {
            "symbol": "FPT",
            "side": "buy",
            "shares": 10,
            "price_vnd": 1000,
            "traded_at": NOW + timedelta(days=3),
        },
    ],
)
def test_trade_rejects_bad_input(db, user, frozen_clock, data):
    with pytest.raises(ValidationError):
        service.create_trade(db, user, data)


def test_delete_trade_keeps_ledger_consistent(db, user, frozen_clock):
    buy = _trade(db, user, "buy", 100, 100000, days_ago=2)
    sell = _trade(db, user, "sell", 60, 110000, days_ago=1)
    with pytest.raises(ValidationError) as err:
        service.delete_trade(db, user, buy["id"])  # xóa lệnh mua thì lệnh bán thành bán khống
    assert "Không xóa được" in err.value.message
    assert service.delete_trade(db, user, sell["id"]) == sell["id"]
    assert service.delete_trade(db, user, buy["id"]) == buy["id"]
    assert service.list_trades(db, user) == []
    with pytest.raises(NotFoundError):
        service.delete_trade(db, user, buy["id"])


def test_cash_rules(db, user, frozen_clock):
    with pytest.raises(ValidationError):
        service.create_cash(db, user, {"kind": "deposit", "amount_vnd": 0})
    with pytest.raises(ValidationError):
        service.create_cash(db, user, {"kind": "gift", "amount_vnd": 1000})
    first = service.create_cash(
        db, user, {"kind": "deposit", "amount_vnd": 5_000_000, "happened_at": NOW - timedelta(days=1)}
    )
    second = service.create_cash(db, user, {"kind": "withdraw", "amount_vnd": 1_000_000, "note": " rút bớt "})
    assert second["note"] == "rút bớt" and second["happened_at"] == NOW
    assert [c["id"] for c in service.list_cash(db, user)] == [second["id"], first["id"]]  # mới nhất trước
    assert service.build_portfolio(db, user.user_id, BOARD)["cash_vnd"] == 4_000_000
    service.delete_cash(db, user, second["id"])
    assert service.build_portfolio(db, user.user_id, BOARD)["deposited_vnd"] == 5_000_000


def test_signal_levels_follow_bot_guard(db, user):
    s = service.serialize_signal(_signal(db, user))
    assert s["levels"] == {
        "stop_price_vnd": 145992,  # 156.981 x 0,93
        "trail_start_price_vnd": 169539,  # x 1,08
        "take_profit_price_vnd": 180528,  # x 1,15
        "sellable_at": NOW + timedelta(days=2),
    }
    assert s["guard"] == GUARD and s["status"] == "new" and s["trade_id"] is None
    # Lệnh mua không có giá (lệnh cũ của bot) và lệnh bán thì không có mốc.
    assert service.serialize_signal(_signal(db, user, feed_trade_id=6, price_vnd=None))["levels"] is None
    sold = _signal(db, user, feed_trade_id=7, side="sell", pnl_vnd=-120000, sellable_at=None)
    assert service.serialize_signal(sold)["levels"] is None


def test_follow_signal_records_trade_and_cannot_decide_twice(db, user, frozen_clock):
    signal = _signal(db, user)
    out = service.follow_signal(
        db, user, signal.id, {"shares": 10, "price_vnd": 157000, "note": "khớp lô lẻ"}
    )
    trade = out["trade"]
    assert (trade["symbol"], trade["side"], trade["shares"], trade["price_vnd"]) == ("FRT", "buy", 10, 157000)
    assert (trade["fee_vnd"], trade["signal_id"], trade["note"]) == (2355, signal.id, "khớp lô lẻ")
    assert (out["signal"]["status"], out["signal"]["trade_id"], out["signal"]["decided_at"]) == (
        "followed",
        trade["id"],
        NOW,
    )
    assert service.held_shares(db, user.user_id) == {"FRT": 10}
    with pytest.raises(ConflictError) as err:
        service.skip_signal(db, user, signal.id)
    assert "đã làm theo" in err.value.message
    with pytest.raises(ConflictError):
        service.follow_signal(db, user, signal.id, {"shares": 1, "price_vnd": 1000})

    # Xóa lệnh thật: tín hiệu vẫn là đã làm theo, chỉ mất liên kết.
    service.delete_trade(db, user, trade["id"])
    db.refresh(signal)
    assert (signal.status, signal.trade_id) == ("followed", None)


def test_skip_signal_and_follow_sell_needs_holding(db, user, frozen_clock):
    skipped = service.skip_signal(db, user, _signal(db, user).id)
    assert skipped["status"] == "skipped" and skipped["decided_at"] == NOW
    with pytest.raises(ConflictError) as err:
        service.follow_signal(db, user, skipped["id"], {"shares": 1, "price_vnd": 1000})
    assert "bỏ qua" in err.value.message

    sell = _signal(db, user, feed_trade_id=9, side="sell", pnl_vnd=50000, sellable_at=None)
    with pytest.raises(ValidationError):  # sổ thật không giữ FRT thì không ghi bán theo tín hiệu được
        service.follow_signal(db, user, sell.id, {"shares": 5, "price_vnd": 160000})
    db.refresh(sell)
    assert sell.status == "new"
    # Tín hiệu hết hạn vẫn ghi lại được là đã bỏ qua.
    old = _signal(db, user, feed_trade_id=10, status="expired")
    assert service.skip_signal(db, user, old.id)["status"] == "skipped"
    with pytest.raises(NotFoundError):
        service.skip_signal(db, user, 999999)


def test_list_signals_filters_and_orders_newest_first(db, user):
    a = _signal(db, user, feed_trade_id=1, status="expired")
    b = _signal(db, user, feed_trade_id=2, symbol="FPT")
    c = _signal(db, user, feed_trade_id=3)
    assert [s["id"] for s in service.list_signals(db, user, "all")] == [c.id, b.id, a.id]
    assert [s["id"] for s in service.list_signals(db, user, "new")] == [c.id, b.id]
    assert [s["id"] for s in service.list_signals(db, user, "all", symbol="frt")] == [c.id, a.id]
    assert [s["id"] for s in service.list_signals(db, user, "all", limit=1)] == [c.id]
    assert service.count_new_signals(db, user.user_id) == 2
