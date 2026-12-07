"""Công cụ AI của Chứng khoán (chỉ chủ tài khoản, nhóm `stock` trong `core.accounts.OWNER_ONLY_GROUPS`).

Đọc: tổng quan, hồ sơ một mã, tín hiệu, danh mục thật, mốc canh giá. Ghi: quyết một tín hiệu, ghi lệnh thật,
ghi nạp rút, đặt và hủy mốc canh giá. Sổ thật là lệnh người dùng tự đặt ở công ty chứng khoán rồi kể lại; không
công cụ nào đặt lệnh. Mốc canh giá chỉ để trợ lý báo khi giá chạm, không bán hộ. Mô tả công cụ dặn model chỉ thuật
lại số liệu và việc bot đã làm, không khuyên mua bán, không khuyên mức giá.
"""

from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field

from app.ai import actions as act
from app.ai.schemas import AiError, ToolContext, ToolOutput, ToolSpec
from app.core import clock
from app.core.errors import AppError
from app.integrations.stock_feed import client
from app.modules.stock import service

MAX_SIGNALS = 30
MAX_NEWS = 5
MAX_VERDICTS = 3
MAX_MOVERS = 5
MAX_BOT_POSITIONS = 15

NEUTRAL_RULE = (
    "Luật trả lời: chỉ thuật lại số liệu và việc bot đã làm, mọi con số lấy từ công cụ, không tự tính "
    "hay đoán thêm. Không khuyên mua bán, không nói nên mua, nên bán hay khuyến nghị, không dự đoán giá; người "
    "dùng tự quyết. Số của bot là của bot (tiền giả lập, giá thật), không phải sổ của người dùng. Người dùng đã "
    "biết điều này: gọi là bot, không gắn chữ giả lập vào tên bot và không nhắc lại, trừ khi được hỏi tiền của bot "
    "là thật hay không."
)
NOTE = (
    "Số của bot là của bot, không phải sổ của người dùng; sổ thật là lệnh người dùng tự ghi. Chỉ thuật lại số "
    "liệu, không khuyên mua bán; người dùng tự quyết."
)
ALERT_RULE = (
    "Mốc canh giá chỉ để trợ lý báo vào chat khi giá chạm mốc; trợ lý không bán hộ, không đặt lệnh. Muốn tự động "
    "bán thì người dùng đặt lệnh điều kiện trên app công ty chứng khoán với cùng mức giá, nhắc điều này khi đặt "
    "mốc. Không khuyên mức giá, không gợi ý đặt mốc ở đâu, không nói nên bán: người dùng tự chọn mốc. Nếu được "
    "hỏi thì chỉ thuật lại mốc bán của bot như một số liệu. Mọi con số lấy từ công cụ."
)
ALERT_STATUS_LABEL = {"active": "dang_canh", "triggered": "da_cham", "cancelled": "da_huy"}
STATUS_LABEL = {"new": "moi", "followed": "da_lam_theo", "skipped": "bo_qua", "expired": "het_han"}
SIDE_LABEL = {"buy": "mua", "sell": "bán"}
OPEN_MAIN = ("Mở Chứng khoán", service.SCREEN_MAIN)


# ---------- Tiện ích ----------


def _when(at: datetime | None, tz: str) -> str | None:
    return clock.to_local(at, tz).strftime("%H:%M %d/%m/%Y") if at is not None else None


def _epoch(value, tz: str) -> str | None:
    return _when(service.from_epoch(value), tz)


def _num(value, digits: int = 2):
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return round(value, digits)


def _vnd(value) -> int | None:
    return service.to_int(value)


def _compact(data: dict) -> dict:
    return {k: v for k, v in data.items() if v is not None}


def _aware(at: datetime | None, tz: str) -> datetime | None:
    """Model đôi khi đưa giờ không múi giờ: hiểu là giờ của người dùng."""
    if at is not None and at.tzinfo is None:
        return at.replace(tzinfo=ZoneInfo(tz))
    return at


def _call(fn, *args, **kwargs):
    """Lỗi nghiệp vụ của service thành AiError kèm câu của từng trường, để model biết cần hỏi lại gì."""
    try:
        return fn(*args, **kwargs)
    except AppError as exc:
        message = exc.message
        if exc.fields and message == AppError.message:  # câu chung chung: thêm câu của từng trường
            message = f"{message} {' '.join(exc.fields.values())}"
        raise AiError(exc.code, message) from exc


def _open_symbol(symbol: str) -> dict:
    return act.open_screen(f"Mở {symbol}", service.SCREEN_SYMBOL, {"symbol": symbol})


def _signal_brief(s: dict, tz: str) -> dict:
    levels = s.get("levels")
    return {
        "signal_id": s["id"],
        "bot": f"{s['bot_name']}",
        "ma": s["symbol"],
        "chieu": SIDE_LABEL[s["side"]],
        "so_cp": s["shares"],
        "gia_vnd": s["price_vnd"],
        "so_tien_vnd": s["amount_vnd"],
        "lai_lo_cua_bot_vnd": s["pnl_vnd"],
        "ly_do_cua_bot": s["reason"],
        "luc": _when(s["traded_at"], tz),
        "trang_thai": STATUS_LABEL[s["status"]],
        "lenh_that_id": s["trade_id"],
        "luat_giu_hang_cua_bot": s["guard"],
        "moc_ban_cua_bot": (
            {
                "cat_lo_vnd": levels["stop_price_vnd"],
                "bat_dau_bam_dinh_vnd": levels["trail_start_price_vnd"],
                "chot_nua_vnd": levels["take_profit_price_vnd"],
                "hang_ve_luc": _when(levels["sellable_at"], tz),
            }
            if levels
            else None
        ),
    }


def _trade_brief(t: dict, tz: str) -> dict:
    return {
        "lenh_id": t["id"],
        "ma": t["symbol"],
        "chieu": SIDE_LABEL[t["side"]],
        "so_cp": t["shares"],
        "gia_vnd": t["price_vnd"],
        "phi_vnd": t["fee_vnd"],
        "gia_tri_vnd": t["shares"] * t["price_vnd"],
        "luc": _when(t["traded_at"], tz),
        "signal_id": t["signal_id"],
        "ghi_chu": t["note"],
    }


def _alert_brief(a: dict, tz: str) -> dict:
    """Một mốc canh giá cho model; trường không áp dụng cho loại mốc thì bỏ."""
    trailing = a["kind"] == "trailing"
    return _compact(
        {
            "alert_id": a["id"],
            "ma": a["symbol"],
            "loai": service.ALERT_LABEL[a["kind"]],
            "gia_moc_vnd": a["price_vnd"],
            "gia_bat_dau_bam_vnd": a["start_price_vnd"],
            "roi_tu_dinh_pct": a["trail_pct"],
            "dinh_da_thay_vnd": a["peak_price_vnd"],
            "dang_bam": (a["trigger_price_vnd"] is not None) if trailing else None,
            "muc_se_bao_vnd": a["trigger_price_vnd"],
            "trang_thai": ALERT_STATUS_LABEL[a["status"]],
            "cham_luc": _when(a["triggered_at"], tz),
            "gia_luc_cham_vnd": a["triggered_price_vnd"],
            "dat_theo_signal_id": a["signal_id"],
            "ghi_chu": a["note"],
        }
    )


def _holding_brief(h: dict | None, tz: str | None = None) -> dict | None:
    """`tz` có thì kèm các mốc canh giá đang canh của mã."""
    if h is None:
        return None
    alerts = {"moc_canh_gia": [_alert_brief(a, tz) for a in h.get("alerts") or []]} if tz else {}
    return {
        "ma": h["symbol"],
        "ten": h["name"],
        "so_cp": h["shares"],
        "gia_von_bq_vnd": h["avg_price_vnd"],
        "tong_von_vnd": h["cost_vnd"],
        "gia_vnd": h["price_vnd"],
        "gia_tri_vnd": h["value_vnd"],
        "lai_lo_vnd": h["pnl_vnd"],
        "lai_lo_pct": h["pnl_pct"],
        **alerts,
    }


def _portfolio_brief(p: dict, tz: str) -> dict:
    return {
        "da_nap_tru_rut_vnd": p["deposited_vnd"],
        "tien_mat_vnd": p["cash_vnd"],
        "dang_giu": [_holding_brief(h, tz) for h in p["holdings"]],
        "gia_tri_co_phieu_vnd": p["holdings_value_vnd"],
        "tong_tai_san_vnd": p["total_value_vnd"],
        "lai_lo_vnd": p["pnl_vnd"],
        "lai_lo_pct": p["pnl_pct"],
        "lai_lo_da_chot_vnd": p["realized_pnl_vnd"],
        "co_gia_hien_tai": p["prices_ok"],
    }


# ---------- Đầu vào ----------


class EmptyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SymbolInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(description="Mã chứng khoán trong rổ cổ phiếu, ví dụ FPT, FRT, VCB")


class ListSignalsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["new", "followed", "skipped", "expired", "all"] | None = Field(
        description="new: chưa quyết; followed: đã làm theo; skipped: bỏ qua; expired: hết hạn; null là new"
    )
    symbol: str | None = Field(description="Chỉ tín hiệu của một mã; null là mọi mã")
    limit: int | None = Field(description="Mặc định 10, tối đa 30")


class DecideSignalInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    signal_id: int = Field(description="Số tín hiệu (trong tin báo tín hiệu hoặc từ list_stock_signals)")
    decision: Literal["followed", "skipped"] = Field(
        description="followed: người dùng đã tự đặt lệnh theo tín hiệu; skipped: người dùng bỏ qua"
    )
    shares: int | None = Field(
        description="Số cổ phiếu người dùng khớp thật; bắt buộc khi followed, không lấy số của bot"
    )
    price_vnd: int | None = Field(
        description="Giá khớp thật một cổ phiếu, đồng (156,9 = 156900); bắt buộc khi followed"
    )
    fee_vnd: int | None = Field(description="Phí và thuế người dùng nói; null thì tính mặc định")
    traded_at: datetime | None = Field(description="Lúc khớp, ISO 8601 có múi giờ; null là bây giờ")
    note: str | None
    create_alerts: bool | None = Field(
        description=(
            "true chỉ khi người dùng nói muốn đặt luôn mốc canh giá theo mốc bán của bot (ba mốc tính trên giá "
            "khớp thật); null hoặc false là không đặt"
        )
    )


class SetAlertInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(description="Mã chứng khoán trong rổ cổ phiếu, ví dụ HPG")
    kind: Literal["stop_loss", "take_profit", "trailing"] = Field(
        description=(
            "stop_loss: dừng lỗ, báo khi giá xuống tới mốc; take_profit: chốt lời, báo khi giá lên tới mốc; "
            "trailing: bám đỉnh, báo khi giá rơi một số phần trăm từ đỉnh"
        )
    )
    price_vnd: int | None = Field(
        description="Giá mốc người dùng chọn, đồng (17,82 = 17820); dùng cho stop_loss và take_profit"
    )
    start_price_vnd: int | None = Field(
        description="Giá bắt đầu bám đỉnh người dùng chọn, đồng; chỉ dùng cho trailing"
    )
    trail_pct: float | None = Field(
        description="Rơi bao nhiêu phần trăm từ đỉnh thì báo, từ 1 tới 50; chỉ dùng cho trailing"
    )
    note: str | None


class ListAlertsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["active", "triggered", "cancelled", "all"] | None = Field(
        description="active: đang canh; triggered: đã chạm; cancelled: đã hủy; null là active"
    )
    symbol: str | None = Field(description="Chỉ mốc của một mã; null là mọi mã")


class CancelAlertInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    alert_id: int = Field(description="Số mốc canh giá (từ list_stock_alerts hoặc tin báo mốc)")


class RecordTradeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(description="Mã chứng khoán, ví dụ FPT")
    side: Literal["buy", "sell"] = Field(description="buy: mua; sell: bán")
    shares: int = Field(description="Số cổ phiếu, số nguyên dương")
    price_vnd: int = Field(description="Giá khớp một cổ phiếu, đồng (giá bảng 25,3 nghĩa là 25300)")
    fee_vnd: int | None = Field(
        description="Phí và thuế người dùng nói; null thì tính mặc định (mua 0,15%, bán 0,25%)"
    )
    traded_at: datetime | None = Field(description="Lúc khớp, ISO 8601 có múi giờ; null là bây giờ")
    note: str | None


class RecordCashInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["deposit", "withdraw"] = Field(description="deposit: nạp tiền; withdraw: rút tiền")
    amount_vnd: int = Field(description="Số tiền, đồng, số nguyên dương (5 triệu = 5000000)")
    happened_at: datetime | None = Field(description="Lúc nạp hoặc rút, ISO 8601 có múi giờ; null là bây giờ")
    note: str | None


# ---------- Đọc ----------


def _bot_brief(bot: dict) -> dict:
    positions = [
        {
            "ma": p.get("symbol"),
            "so_cp": p.get("shares"),
            "gia_von_vnd": _vnd(p.get("avg_price")),
            "gia_vnd": _vnd(p.get("price")),
            "lai_lo_pct": _num(p.get("pnl_pct")),
        }
        for p in (bot.get("positions") or [])[:MAX_BOT_POSITIONS]
    ]
    return {
        "bot_id": bot.get("id"),
        "ten": f"{bot.get('name')}",
        "mo_ta": bot.get("description"),
        "tam_dung": bool(bot.get("paused")),
        "von_ban_dau_vnd": _vnd(bot.get("start")),
        "tien_mat_vnd": _vnd(bot.get("cash")),
        "tai_san_vnd": _vnd(bot.get("equity")),
        "lai_lo_vnd": _vnd(bot.get("pnl")),
        "lai_lo_pct": _num(bot.get("pnl_pct")),
        "lenh_da_dong": bot.get("closed"),
        "thang": bot.get("wins"),
        "thua": bot.get("losses"),
        "dang_giu": positions,
    }


def _mover(row: dict) -> dict:
    return {
        "ma": row.get("symbol"),
        "ten": row.get("name"),
        "gia_vnd": _vnd(row.get("price")),
        "thay_doi_pct": _num(row.get("change_pct")),
    }


def run_overview(ctx: ToolContext, data: EmptyInput) -> ToolOutput:
    raw = client.fetch_overview()  # lỗi có code: STOCK_FEED_NOT_CONNECTED, STOCK_FEED_UNAVAILABLE
    board = raw.get("board") or []
    ranked = sorted(
        (r for r in board if isinstance(r.get("change_pct"), int | float)), key=lambda r: r["change_pct"]
    )
    index, market = raw.get("index") or {}, raw.get("session") or {}
    portfolio = service.build_portfolio(ctx.session, ctx.user.user_id, board)
    result = {
        "vnindex": {"gia_tri": _num(index.get("value")), "thay_doi_pct": _num(index.get("change_pct"))},
        "phien": {"trang_thai": market.get("label"), "dang_giao_dich": bool(market.get("live"))},
        "bot": [_bot_brief(b) for b in raw.get("bots") or []],
        "tang_manh_nhat": [_mover(r) for r in reversed(ranked[-MAX_MOVERS:])],
        "giam_manh_nhat": [_mover(r) for r in ranked[:MAX_MOVERS]],
        "danh_muc_that": _portfolio_brief(portfolio, ctx.user.timezone),
        "tin_hieu_chua_quyet": service.count_new_signals(ctx.session, ctx.user.user_id),
        "moc_canh_gia_dang_canh": service.count_active_alerts(ctx.session, ctx.user.user_id),
        "ghi_chu": NOTE,
    }
    return ToolOutput(result=result, actions=[act.open_screen(*OPEN_MAIN)])


MAX_CRYPTO_TRADES = 8
CRYPTO_NOTE = (
    "Phần tiền ảo chỉ để xem các bot (đơn vị USD). Trợ lý không mua bán tiền ảo, không có sổ thật, tín hiệu hay "
    "mốc canh giá cho tiền ảo."
)


def _crypto_bot_brief(bot: dict) -> dict:
    return _compact(
        {
            "ten": f"{bot.get('name')}",
            "tam_dung": bool(bot.get("paused")),
            "von_usd": _num(bot.get("start")),
            "tai_san_usd": _num(bot.get("equity")),
            "lai_lo_usd": _num(bot.get("pnl")),
            "lai_lo_pct": _num(bot.get("pnl_pct")),
            "tien_mat_usd": _num(bot.get("cash")),
            "lenh_da_dong": bot.get("closed"),
            "thang": bot.get("wins"),
            "thua": bot.get("losses"),
            "mat_trang": bot.get("rugs"),
            "hoi_claude_hom_nay": bot.get("claude_calls_today") if bot.get("uses_claude") else None,
            "dang_giu": [p.get("symbol") for p in (bot.get("positions") or [])[:MAX_BOT_POSITIONS]],
        }
    )


def run_crypto_overview(ctx: ToolContext, data: EmptyInput) -> ToolOutput:
    raw = client.fetch_crypto_overview()  # lỗi có code: STOCK_FEED_NOT_CONNECTED, STOCK_FEED_UNAVAILABLE
    totals = raw.get("totals") or {}
    result = {
        "dang_chay": bool(raw.get("running")),
        "btc_1_gio_pct": _num(raw.get("btc_change_1h")),
        "tong": _compact(
            {
                "so_bot": totals.get("bots"),
                "von_usd": _num(totals.get("start")),
                "tai_san_usd": _num(totals.get("equity")),
                "lai_lo_usd": _num(totals.get("pnl")),
                "lai_lo_pct": _num(totals.get("pnl_pct")),
                "tien_mat_usd": _num(totals.get("cash")),
                "lenh_dang_giu": totals.get("positions"),
                "lenh_da_dong": totals.get("closed"),
                "thang": totals.get("wins"),
                "thua": totals.get("losses"),
            }
        ),
        "bot": [_crypto_bot_brief(b) for b in raw.get("bots") or []],
        "lenh_gan_day": [
            _compact(
                {
                    "luc": _epoch(t.get("ts"), ctx.user.timezone),
                    "bot": t.get("bot"),
                    "coin": t.get("symbol"),
                    "chieu": "mua" if t.get("side") == "buy" else "ban",
                    "so_tien_usd": _num(t.get("amount")),
                    "lai_lo_usd": _num(t.get("pnl")),
                    "ly_do": t.get("reason"),
                }
            )
            for t in (raw.get("trades") or [])[:MAX_CRYPTO_TRADES]
        ],
        "ghi_chu": CRYPTO_NOTE,
    }
    return ToolOutput(result=result, actions=[act.open_screen("Mở Tiền ảo", "crypto")])


def _technical(t: dict | None) -> dict | None:
    if not t:
        return None
    return _compact(
        {
            "rsi": _num(t.get("rsi"), 1),
            "ma20_vnd": _vnd(t.get("ma20")),
            "ma50_vnd": _vnd(t.get("ma50")),
            "dinh_20_phien_vnd": _vnd(t.get("high20")),
            "duoi_dinh_20_phien_pct": _num(t.get("below_high_pct")),
            "khoi_luong_so_voi_binh_quan": _num(t.get("vol_ratio")),
            "gia_tri_giao_dich_bq_ti": _num(t.get("avg_value_bn")),
            "khoi_ngoai_mua_rong_ti": _num(t.get("foreign_net_bn")),
            "diem_ky_thuat": _num(t.get("score")),
        }
    )


def _fundamentals(f: dict | None) -> dict | None:
    if not f:
        return None
    return _compact(
        {
            "ky_bao_cao": f.get("period"),
            "ngay_cong_bo": f.get("published"),
            "von_hoa_ti": _num(f.get("market_cap_bn")),
            "pe": _num(f.get("pe")),
            "pb": _num(f.get("pb")),
            "pe_trung_vi_cua_chinh_ma": _num(f.get("pe_own_median")),
            "roe_pct": _num(f.get("roe_pct")),
            "roa_pct": _num(f.get("roa_pct")),
            "bien_loi_nhuan_rong_pct": _num(f.get("net_margin_pct")),
            "bien_loi_nhuan_gop_pct": _num(f.get("gross_margin_pct")),
            "no_tren_von_chu": _num(f.get("debt_to_equity")),
            "loi_suat_co_tuc_pct": _num(f.get("dividend_yield_pct")),
            "tang_truong_doanh_thu_pct": _num(f.get("revenue_growth_pct")),
            "tang_truong_loi_nhuan_pct": _num(f.get("profit_growth_pct")),
            "tang_truong_loi_nhuan_4_quy_pct": _num(f.get("profit_growth_ttm_pct")),
            "no_xau_pct": _num(f.get("npl_pct")),
            "nim_pct": _num(f.get("nim_pct")),
            "casa_pct": _num(f.get("casa_pct")),
            "xep_hang_cua_cong_ty_chung_khoan": f.get("broker_rating"),
            "gia_muc_tieu_cua_cong_ty_chung_khoan_vnd": _vnd(f.get("broker_target")),
            "so_huu_nuoc_ngoai_pct": _num(f.get("foreign_pct")),
        }
    )


def _scores(s: dict | None) -> dict | None:
    if not s:
        return None
    return {
        "thang_diem": "0 tới 1, so với các mã cùng nhóm",
        "dinh_gia": _num(s.get("value"), 3),
        "chat_luong": _num(s.get("quality"), 3),
        "tang_truong": _num(s.get("growth"), 3),
        "tong": _num(s.get("total"), 3),
        "nhom_so_sanh": s.get("peer_group"),
        "so_ma_trong_nhom": s.get("peers"),
    }


def run_symbol(ctx: ToolContext, data: SymbolInput) -> ToolOutput:
    symbol = _call(service.normalize_symbol, data.symbol)
    raw = client.fetch_symbol(symbol)  # lỗi có code: STOCK_SYMBOL_UNKNOWN, STOCK_FEED_UNAVAILABLE
    tz = ctx.user.timezone
    mine = service.my_holding(ctx.session, ctx.user.user_id, symbol, raw.get("price"), raw.get("name"))
    signals = service.list_signals(ctx.session, ctx.user, status="all", limit=3, symbol=symbol)
    alerts = service.list_alerts(ctx.session, ctx.user, status="active", symbol=symbol)
    result = {
        "ma": symbol,
        "ten": raw.get("name"),
        "san": raw.get("exchange"),
        "nganh": raw.get("sector"),
        "gia": {
            "gia_vnd": _vnd(raw.get("price")),
            "tham_chieu_vnd": _vnd(raw.get("ref")),
            "tran_vnd": _vnd(raw.get("ceiling")),
            "san_vnd": _vnd(raw.get("floor")),
            "thay_doi_pct": _num(raw.get("change_pct")),
            "khoi_luong": raw.get("volume"),
            "cap_nhat_luc": _epoch(raw.get("updated_at"), tz),
        },
        "ky_thuat": _technical(raw.get("technical")),
        "co_ban": _fundamentals(raw.get("fundamentals")),
        "diem_xep_hang": _scores(raw.get("scores")),
        "da_gia": raw.get("profile"),
        "tin_tuc": [
            {
                "luc": _epoch(n.get("ts"), tz),
                "tieu_de": n.get("title"),
                "nguon": n.get("source"),
                "sac_thai": n.get("sentiment") or None,
            }
            for n in (raw.get("news") or [])[:MAX_NEWS]
        ],
        "nhan_dinh_cua_bot_claude": [
            {
                "bot": f"{v.get('bot') or v.get('bot_id')}",
                "luc": _epoch(v.get("ts"), tz),
                "bot_quyet_dinh": "mua" if v.get("decision") == "buy" else "bỏ qua",
                "do_tin": _num(v.get("confidence")),
                "ly_do": v.get("reason"),
            }
            for v in (raw.get("verdicts") or [])[:MAX_VERDICTS]
        ],
        "moi_bot_nghi_gi": [
            {
                "bot": f"{b.get('bot') or b.get('bot_id')}",
                "trang_thai": b.get("status"),
                "ly_do": b.get("reasons") or [],
            }
            for b in raw.get("bot_views") or []
        ],
        "bot_dang_giu": [
            {
                "bot": f"{h.get('bot') or h.get('bot_id')}",
                "so_cp": h.get("shares"),
                "gia_von_vnd": _vnd(h.get("avg_price")),
                "lai_lo_pct": _num(h.get("pnl_pct")),
                "ban_duoc_tu": _epoch(h.get("sellable_at"), tz),
            }
            for h in raw.get("holders") or []
        ],
        "so_that_dang_giu": _holding_brief(mine),
        "moc_canh_gia_dang_canh": [_alert_brief(a, tz) for a in alerts],
        "tin_hieu_gan_day": [_signal_brief(s, tz) for s in signals],
        "ghi_chu": NOTE,
    }
    return ToolOutput(result=result, actions=[_open_symbol(symbol)])


def run_list_signals(ctx: ToolContext, data: ListSignalsInput) -> ToolOutput:
    limit = min(max(data.limit or 10, 1), MAX_SIGNALS)
    items = _call(
        service.list_signals,
        ctx.session,
        ctx.user,
        status=data.status or "new",
        limit=limit,
        symbol=data.symbol or None,
    )
    tz = ctx.user.timezone
    return ToolOutput(
        result={"tin_hieu": [_signal_brief(s, tz) for s in items], "ghi_chu": NOTE},
        actions=[act.open_screen(*OPEN_MAIN)],
    )


def run_portfolio(ctx: ToolContext, data: EmptyInput) -> ToolOutput:
    portfolio = service.get_portfolio(ctx.session, ctx.user)
    tz = ctx.user.timezone
    recent = service.list_trades(ctx.session, ctx.user, limit=5)
    result = {
        **_portfolio_brief(portfolio, tz),
        "lenh_gan_day": [_trade_brief(t, tz) for t in recent],
        "ghi_chu": (
            "Sổ thật do người dùng tự ghi. co_gia_hien_tai false nghĩa là chưa lấy được giá thị trường, các số "
            "giá trị và lãi lỗ chưa chốt để trống; không tự ước lượng."
        ),
    }
    return ToolOutput(result=result, actions=[act.open_screen(*OPEN_MAIN)])


# ---------- Ghi ----------


def run_decide_signal(ctx: ToolContext, data: DecideSignalInput) -> ToolOutput:
    tz = ctx.user.timezone
    if data.decision == "skipped":
        signal = _call(service.skip_signal, ctx.session, ctx.user, data.signal_id)
        return ToolOutput(result={"da_ghi": "bo_qua", "tin_hieu": _signal_brief(signal, tz)})
    if data.shares is None or data.price_vnd is None:
        signal = _call(service.get_signal, ctx.session, ctx.user, data.signal_id)
        raise AiError(
            "VALIDATION_ERROR",
            f"Chưa ghi được: cần số cổ phiếu và giá khớp thật của người dùng cho lệnh "
            f"{SIDE_LABEL[signal['side']]} {signal['symbol']}. Hỏi lại người dùng đã khớp bao nhiêu cổ phiếu, giá "
            "bao nhiêu; không tự lấy số của bot.",
        )
    out = _call(
        service.follow_signal,
        ctx.session,
        ctx.user,
        data.signal_id,
        {
            "shares": data.shares,
            "price_vnd": data.price_vnd,
            "fee_vnd": data.fee_vnd,
            "traded_at": _aware(data.traded_at, tz),
            "note": data.note,
            "create_alerts": bool(data.create_alerts),  # trong chat chỉ đặt mốc khi người dùng nói rõ
        },
    )
    note = "Đã ghi lệnh vào sổ thật. Đây chỉ là ghi sổ, trợ lý không đặt lệnh."
    if out["alerts"]:
        note += " Đã đặt mốc canh giá theo mốc bán của bot, tính trên giá khớp thật. " + service.ALERT_NOTICE
    return ToolOutput(
        result={
            "da_ghi": "da_lam_theo",
            "tin_hieu": _signal_brief(out["signal"], tz),
            "lenh_that": _trade_brief(out["trade"], tz),
            "moc_canh_gia_da_dat": [_alert_brief(a, tz) for a in out["alerts"]],
            "ghi_chu": note,
        },
        actions=[_open_symbol(out["trade"]["symbol"])],
    )


def _will_trigger_now(alert: dict, price: int | None) -> bool | None:
    """Mốc dừng lỗ, chốt lời đặt ở phía đã qua của giá hiện tại thì lần kiểm tới sẽ báo ngay."""
    if price is None or alert["kind"] == "trailing":
        return None
    return price <= alert["price_vnd"] if alert["kind"] == "stop_loss" else price >= alert["price_vnd"]


def run_set_alert(ctx: ToolContext, data: SetAlertInput) -> ToolOutput:
    label = service.ALERT_LABEL[data.kind]
    if data.kind == "trailing" and (data.start_price_vnd is None or data.trail_pct is None):
        raise AiError(
            "VALIDATION_ERROR",
            "Chưa đặt được mốc bám đỉnh: cần giá bắt đầu bám và mức rơi phần trăm từ đỉnh do người dùng chọn. Hỏi "
            "lại người dùng, không tự đề xuất con số.",
        )
    if data.kind != "trailing" and data.price_vnd is None:
        raise AiError(
            "VALIDATION_ERROR",
            f"Chưa đặt được mốc {label}: cần giá mốc do người dùng chọn. Hỏi lại người dùng, không tự đề xuất "
            "mức giá.",
        )
    alert = _call(service.create_alert, ctx.session, ctx.user, data.model_dump())
    price = service.current_price(alert["symbol"])
    result = {
        "da_dat": _alert_brief(alert, ctx.user.timezone),
        "gia_hien_tai_vnd": price,
        "se_bao_ngay_lan_kiem_toi": _will_trigger_now(alert, price),
        "ghi_chu": (
            "Mốc cũ cùng loại của mã (nếu có) đã được thay. Job kiểm giá mỗi 2 phút trong giờ có giá. "
            + service.ALERT_NOTICE
        ),
    }
    return ToolOutput(result=_compact(result), actions=[_open_symbol(alert["symbol"])])


def run_list_alerts(ctx: ToolContext, data: ListAlertsInput) -> ToolOutput:
    items = _call(
        service.list_alerts, ctx.session, ctx.user, status=data.status or "active", symbol=data.symbol or None
    )
    tz = ctx.user.timezone
    return ToolOutput(
        result={"moc_canh_gia": [_alert_brief(a, tz) for a in items], "ghi_chu": service.ALERT_NOTICE},
        actions=[act.open_screen(*OPEN_MAIN)],
    )


def run_cancel_alert(ctx: ToolContext, data: CancelAlertInput) -> ToolOutput:
    alert = _call(service.get_alert, ctx.session, ctx.user, data.alert_id)
    if alert["status"] != "active":
        state = "đã chạm" if alert["status"] == "triggered" else "đã hủy"
        raise AiError(
            "CONFLICT", f"Mốc canh giá số {alert['id']} {state} rồi, không còn canh nên không cần hủy."
        )
    _call(service.delete_alert, ctx.session, ctx.user, data.alert_id)
    return ToolOutput(
        result={"da_huy": _alert_brief({**alert, "status": "cancelled"}, ctx.user.timezone)},
        actions=[_open_symbol(alert["symbol"])],
    )


def run_record_trade(ctx: ToolContext, data: RecordTradeInput) -> ToolOutput:
    payload = data.model_dump()
    payload["traded_at"] = _aware(data.traded_at, ctx.user.timezone)
    trade = _call(service.create_trade, ctx.session, ctx.user, payload)
    return ToolOutput(
        result={
            "lenh_that": _trade_brief(trade, ctx.user.timezone),
            "ghi_chu": "Đã ghi lệnh vào sổ thật. Đây chỉ là ghi sổ, trợ lý không đặt lệnh.",
        },
        actions=[_open_symbol(trade["symbol"])],
    )


def run_record_cash(ctx: ToolContext, data: RecordCashInput) -> ToolOutput:
    payload = data.model_dump()
    payload["happened_at"] = _aware(data.happened_at, ctx.user.timezone)
    cash = _call(service.create_cash, ctx.session, ctx.user, payload)
    return ToolOutput(
        result={
            "khoan_id": cash["id"],
            "loai": "nạp" if cash["kind"] == "deposit" else "rút",
            "so_tien_vnd": cash["amount_vnd"],
            "luc": _when(cash["happened_at"], ctx.user.timezone),
            "ghi_chu": cash["note"],
        },
        actions=[act.open_screen(*OPEN_MAIN)],
    )


TOOLS = [
    ToolSpec(
        name="get_stock_overview",
        label="Đang xem chứng khoán",
        description=(
            "Tổng quan chứng khoán: VN-Index, trạng thái phiên, từng bot (vốn, tài sản, lãi lỗ, mã đang "
            "giữ), mã tăng giảm mạnh nhất rổ cổ phiếu, danh mục thật người dùng tự ghi và số tín hiệu chưa quyết. "
            + NEUTRAL_RULE
        ),
        input_model=EmptyInput,
        run=run_overview,
        phase=4,
    ),
    ToolSpec(
        name="get_stock_symbol",
        label="Đang xem mã chứng khoán",
        description=(
            "Hồ sơ một mã trong rổ cổ phiếu: giá, chỉ báo kỹ thuật, số liệu cơ bản (P/E, ROE, tăng trưởng), điểm xếp "
            "hạng so với cùng nhóm, đà giá, tiêu đề tin, nhận định của bot Claude, mỗi bot đang nghĩ gì "
            "về mã, bot nào đang giữ, phần người dùng đang giữ thật. Hỏi về một mã thì gọi công cụ này, không trả "
            "lời theo trí nhớ. " + NEUTRAL_RULE
        ),
        input_model=SymbolInput,
        run=run_symbol,
        phase=4,
    ),
    ToolSpec(
        name="list_stock_signals",
        label="Đang xem tín hiệu chứng khoán",
        description=(
            "Liệt kê tín hiệu chứng khoán: mỗi tín hiệu là một lệnh bot đã đặt (mã, chiều, số cổ phiếu, "
            "giá, lý do của bot, mốc bán của bot), kèm trạng thái người dùng đã quyết hay chưa. Dùng để tìm "
            "signal_id. " + NEUTRAL_RULE
        ),
        input_model=ListSignalsInput,
        run=run_list_signals,
        phase=4,
    ),
    ToolSpec(
        name="decide_stock_signal",
        label="Đang ghi quyết định tín hiệu",
        description=(
            "Ghi quyết định của người dùng với một tín hiệu chứng khoán. skipped: người dùng bỏ qua. followed: "
            "người dùng báo đã tự đặt lệnh trên app công ty chứng khoán; cần shares và price_vnd là số người dùng "
            "khớp thật, thiếu thì hỏi lại người dùng chứ không lấy số của bot; công cụ ghi một lệnh vào sổ thật "
            "và nối với tín hiệu. Chỉ gọi khi chính người dùng nói đã làm theo hoặc bỏ qua. Trợ lý không đặt "
            "lệnh, chỉ ghi sổ. Tín hiệu đã quyết thì không quyết lại được. Với tín hiệu mua, người dùng muốn thì "
            "đặt luôn mốc canh giá theo mốc bán của bot (create_alerts); mốc chỉ để báo, trợ lý không tự bán. "
            + NEUTRAL_RULE
        ),
        input_model=DecideSignalInput,
        run=run_decide_signal,
        phase=4,
    ),
    ToolSpec(
        name="record_stock_trade",
        label="Đang ghi lệnh chứng khoán",
        description=(
            "Ghi vào sổ thật một lệnh mua hoặc bán cổ phiếu người dùng đã tự đặt và đã khớp ở công ty chứng khoán "
            "(không theo tín hiệu nào; theo tín hiệu thì dùng decide_stock_signal). Chỉ ghi sổ, không đặt lệnh. "
            "Chỉ gọi khi người dùng nói rõ mã, mua hay bán, số cổ phiếu và giá; thiếu thì hỏi lại, không đoán. "
            "Bán nhiều hơn số đang giữ thì công cụ từ chối. " + NEUTRAL_RULE
        ),
        input_model=RecordTradeInput,
        run=run_record_trade,
        phase=4,
    ),
    ToolSpec(
        name="record_stock_cash",
        label="Đang ghi nạp rút chứng khoán",
        description=(
            "Ghi một lần người dùng nạp tiền vào hoặc rút tiền khỏi tài khoản chứng khoán thật, để sổ tính tiền "
            "mặt và lãi lỗ. Chỉ ghi sổ, không chuyển tiền. Chỉ gọi khi người dùng nói rõ nạp hay rút và số tiền."
        ),
        input_model=RecordCashInput,
        run=run_record_cash,
        phase=4,
    ),
    ToolSpec(
        name="get_stock_portfolio",
        label="Đang xem danh mục chứng khoán",
        description=(
            "Danh mục chứng khoán thật người dùng tự ghi: tiền đã nạp trừ rút, tiền mặt, từng mã đang giữ (số cổ "
            "phiếu, giá vốn bình quân, giá hiện tại, lãi lỗ), tổng tài sản, lãi lỗ đã chốt và các lệnh gần đây. "
            + NEUTRAL_RULE
        ),
        input_model=EmptyInput,
        run=run_portfolio,
        phase=4,
    ),
    ToolSpec(
        name="set_stock_alert",
        label="Đang đặt mốc canh giá",
        description=(
            "Đặt một mốc canh giá cho một mã trong rổ cổ phiếu theo đúng con số người dùng nói: dừng lỗ (báo khi giá "
            "xuống tới mốc), chốt lời (báo khi giá lên tới mốc) hoặc bám đỉnh (giá bắt đầu bám và phần trăm rơi từ "
            "đỉnh). Mỗi mã mỗi loại một mốc, đặt lại thì thay mốc cũ; đặt được cả khi chưa giữ mã. Chỉ gọi khi "
            "người dùng nói rõ mã, loại mốc và con số; thiếu thì hỏi lại. " + ALERT_RULE
        ),
        input_model=SetAlertInput,
        run=run_set_alert,
        phase=4,
    ),
    ToolSpec(
        name="list_stock_alerts",
        label="Đang xem mốc canh giá",
        description=(
            "Liệt kê mốc canh giá người dùng đã đặt: đang canh, đã chạm (kèm lúc chạm và giá lúc chạm) hoặc đã hủy; "
            "mốc bám đỉnh có đỉnh đã thấy và mức sẽ báo. Dùng để tìm alert_id. " + ALERT_RULE
        ),
        input_model=ListAlertsInput,
        run=run_list_alerts,
        phase=4,
    ),
    ToolSpec(
        name="cancel_stock_alert",
        label="Đang hủy mốc canh giá",
        description=(
            "Hủy một mốc canh giá đang canh khi người dùng bảo bỏ mốc đó. Mốc đã chạm hoặc đã hủy thì không cần "
            "hủy. " + ALERT_RULE
        ),
        input_model=CancelAlertInput,
        run=run_cancel_alert,
        phase=4,
    ),
    ToolSpec(
        name="get_crypto_overview",
        label="Đang xem bot tiền ảo",
        description=(
            "Tình hình các bot tiền ảo (tính bằng USD): có đang chạy không, tổng tài sản và lãi lỗ, từng bot "
            "(tài sản, lãi lỗ, thắng thua, coin đang giữ) và các lệnh gần đây kèm lý do. Trợ lý không mua bán tiền "
            "ảo và không có sổ thật cho tiền ảo. " + NEUTRAL_RULE
        ),
        input_model=EmptyInput,
        run=run_crypto_overview,
        phase=4,
    ),
]
