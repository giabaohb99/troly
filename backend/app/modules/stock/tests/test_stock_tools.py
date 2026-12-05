"""Công cụ AI của Chứng khoán: quyết tín hiệu (thiếu số thì báo lỗi để AI hỏi lại), ghi sổ, hồ sơ mã rút gọn."""

from datetime import timedelta

import pytest

from app.ai.registry import tool_definition
from app.ai.schemas import AiError, ToolContext
from app.modules.stock import service, tools
from app.modules.stock.models import StockSignal
from app.modules.stock.tests.feed_fake import GUARD, NOW

SPECS = {spec.name: spec for spec in tools.TOOLS}


def _run(db, user, name, **data):
    spec = SPECS[name]
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=NOW)
    return spec.run(ctx, spec.input_model.model_validate(data))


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


def _decide(db, user, signal_id, decision, **more):
    data = {
        "shares": None,
        "price_vnd": None,
        "fee_vnd": None,
        "traded_at": None,
        "note": None,
        "create_alerts": None,
        **more,
    }
    return _run(db, user, "decide_stock_signal", signal_id=signal_id, decision=decision, **data)


def test_decide_followed_without_numbers_asks_back(db, user, frozen_clock):
    signal = _signal(db, user)
    for missing in ({}, {"shares": 10}, {"price_vnd": 157000}):
        with pytest.raises(AiError) as err:
            _decide(db, user, signal.id, "followed", **missing)
        assert err.value.code == "VALIDATION_ERROR"
        assert "Hỏi lại người dùng" in err.value.message and "mua FRT" in err.value.message
        assert "không tự lấy số của bot" in err.value.message
    db.refresh(signal)
    assert signal.status == "new" and service.list_trades(db, user) == []
    with pytest.raises(AiError) as err:
        _decide(db, user, 999999, "followed")
    assert err.value.code == "NOT_FOUND"


def test_decide_followed_records_real_trade(db, user, frozen_clock):
    signal = _signal(db, user)
    out = _decide(db, user, signal.id, "followed", shares=10, price_vnd=157000, note="khớp lô lẻ")
    r = out.result
    assert r["da_ghi"] == "da_lam_theo"
    assert r["tin_hieu"]["trang_thai"] == "da_lam_theo" and r["tin_hieu"]["signal_id"] == signal.id
    assert r["lenh_that"] == {
        "lenh_id": r["tin_hieu"]["lenh_that_id"],
        "ma": "FRT",
        "chieu": "mua",
        "so_cp": 10,
        "gia_vnd": 157000,
        "phi_vnd": 2355,
        "gia_tri_vnd": 1_570_000,
        "luc": "10:00 04/12/2026",
        "signal_id": signal.id,
        "ghi_chu": "khớp lô lẻ",
    }
    assert "không đặt lệnh" in r["ghi_chu"]
    assert out.actions == [
        {"type": "open_screen", "label": "Mở FRT", "screen": "stock_symbol", "params": {"symbol": "FRT"}}
    ]
    with pytest.raises(AiError) as err:
        _decide(db, user, signal.id, "skipped")
    assert err.value.code == "CONFLICT" and "không quyết lại được" in err.value.message


def test_decide_skipped_and_checks_limits(db, user, frozen_clock):
    signal = _signal(db, user)
    out = _decide(db, user, signal.id, "skipped")
    assert out.result["da_ghi"] == "bo_qua" and out.result["tin_hieu"]["trang_thai"] == "bo_qua"

    other = _signal(db, user, feed_trade_id=6)
    for bad in ({"shares": 0, "price_vnd": 157000}, {"shares": 10, "price_vnd": -1}):
        with pytest.raises(AiError) as err:
            _decide(db, user, other.id, "followed", **bad)
        assert err.value.code == "VALIDATION_ERROR"
    with pytest.raises(AiError) as err:  # giá khớp gõ nhầm đơn vị, vượt trần trong mã
        _decide(db, user, other.id, "followed", shares=10, price_vnd=service.MAX_PRICE_VND + 1)
    assert "Giá một cổ phiếu" in err.value.message
    sell = _signal(db, user, feed_trade_id=7, side="sell", sellable_at=None, pnl_vnd=1000)
    with pytest.raises(AiError) as err:  # sổ thật không giữ FRT
        _decide(db, user, sell.id, "followed", shares=5, price_vnd=160000)
    assert "Không ghi bán 5 cổ phiếu FRT" in err.value.message
    with pytest.raises(Exception, match="decision"):
        _decide(db, user, other.id, "maybe")


def test_record_trade_and_cash_then_portfolio(db, user, feed, frozen_clock):
    _run(db, user, "record_stock_cash", kind="deposit", amount_vnd=20_000_000, happened_at=None, note=None)
    out = _run(
        db,
        user,
        "record_stock_trade",
        symbol="fpt",
        side="buy",
        shares=100,
        price_vnd=120000,
        fee_vnd=None,
        traded_at="2026-12-03T14:00:00",  # không múi giờ: hiểu là giờ người dùng
        note=None,
    )
    assert (out.result["lenh_that"]["ma"], out.result["lenh_that"]["phi_vnd"]) == ("FPT", 18000)
    assert out.result["lenh_that"]["luc"] == "14:00 03/12/2026"
    with pytest.raises(AiError) as err:
        _run(
            db, user, "record_stock_trade", symbol="FPT", side="sell", shares=101, price_vnd=120000,
            fee_vnd=None, traded_at=None, note=None,
        )  # fmt: skip
    assert "Không ghi bán 101 cổ phiếu FPT" in err.value.message
    with pytest.raises(AiError):
        _run(db, user, "record_stock_cash", kind="withdraw", amount_vnd=0, happened_at=None, note=None)

    p = _run(db, user, "get_stock_portfolio").result
    assert (p["da_nap_tru_rut_vnd"], p["tien_mat_vnd"], p["co_gia_hien_tai"]) == (20_000_000, 7_982_000, True)
    assert p["dang_giu"] == [
        {
            "ma": "FPT",
            "ten": "FPT",
            "so_cp": 100,
            "gia_von_bq_vnd": 120180,
            "tong_von_vnd": 12_018_000,
            "gia_vnd": 125000,
            "gia_tri_vnd": 12_500_000,
            "lai_lo_vnd": 482_000,
            "lai_lo_pct": 4.01,
            "moc_canh_gia": [],
        }
    ]
    assert (p["tong_tai_san_vnd"], p["lai_lo_vnd"], p["lai_lo_pct"]) == (20_482_000, 482_000, 2.41)
    assert len(p["lenh_gan_day"]) == 1

    feed["status"] = 500  # cổng hỏng: danh mục vẫn trả, chỉ thiếu giá
    from app.integrations.stock_feed import client

    client.clear_cache()
    down = _run(db, user, "get_stock_portfolio").result
    assert down["co_gia_hien_tai"] is False and down["tong_tai_san_vnd"] is None
    with pytest.raises(client.StockFeedUnavailable):  # vòng chat đổi lỗi có mã thành kết quả lỗi cho model
        _run(db, user, "get_stock_overview")


def test_symbol_profile_is_compact(db, user, feed, frozen_clock):
    service.create_trade(db, user, {"symbol": "FRT", "side": "buy", "shares": 10, "price_vnd": 157000})
    _signal(db, user)
    out = _run(db, user, "get_stock_symbol", symbol="frt")
    r = out.result
    assert set(r) == {
        "ma", "ten", "san", "nganh", "gia", "ky_thuat", "co_ban", "diem_xep_hang", "da_gia", "tin_tuc",
        "nhan_dinh_cua_bot_claude", "moi_bot_nghi_gi", "bot_dang_giu", "so_that_dang_giu", "tin_hieu_gan_day",
        "moc_canh_gia_dang_canh", "ghi_chu",
    }  # fmt: skip
    assert r["gia"] == {
        "gia_vnd": 160900,
        "tham_chieu_vnd": 150400,
        "tran_vnd": 160900,
        "san_vnd": 139900,
        "thay_doi_pct": 6.98,
        "khoi_luong": 1195300,
        "cap_nhat_luc": "09:59 04/12/2026",
    }
    assert r["ky_thuat"]["rsi"] == 63.9 and r["ky_thuat"]["ma20_vnd"] == 149000
    assert r["co_ban"]["pe"] == 19.79 and r["co_ban"]["tang_truong_loi_nhuan_pct"] == 101.3
    assert "no_xau_pct" not in r["co_ban"]  # số trống của cổng thì bỏ, không để model đọc null thành 0
    assert r["diem_xep_hang"]["tong"] == 0.511 and r["diem_xep_hang"]["nhom_so_sanh"] == "cả rổ"
    assert r["da_gia"] == {"1 tháng (%)": 11.7, "3 tháng (%)": 18.0, "6 tháng (%)": 35.4}
    assert r["tin_tuc"] == [
        {
            "luc": "10:00 03/12/2026",
            "tieu_de": "FRT mở rộng chuỗi Long Châu",
            "nguon": "Markettimes",
            "sac_thai": "tích cực",
        }
    ]
    assert r["nhan_dinh_cua_bot_claude"][0]["bot_quyet_dinh"] == "mua giả lập"
    assert r["moi_bot_nghi_gi"] == [
        {"bot": "Chuyên gia (giả lập)", "trang_thai": "đang giữ", "ly_do": ["điểm cơ bản 0.51"]}
    ]
    assert r["bot_dang_giu"][0]["so_cp"] == 19 and r["bot_dang_giu"][0]["ban_duoc_tu"] == "10:00 06/12/2026"
    assert r["so_that_dang_giu"]["so_cp"] == 10 and r["so_that_dang_giu"]["gia_von_bq_vnd"] == 157236
    [signal] = r["tin_hieu_gan_day"]
    assert signal["trang_thai"] == "moi" and signal["moc_ban_cua_bot"] == {
        "cat_lo_vnd": 145992,
        "bat_dau_bam_dinh_vnd": 169539,
        "chot_nua_vnd": 180528,
        "hang_ve_luc": "10:00 06/12/2026",
    }
    assert "candles" not in str(r) and "bids" not in str(r)  # nến và sổ lệnh không đưa cho model
    assert out.actions[0]["screen"] == "stock_symbol" and out.actions[0]["params"] == {"symbol": "FRT"}

    from app.integrations.stock_feed import client

    with pytest.raises(client.StockSymbolUnknown):
        _run(db, user, "get_stock_symbol", symbol="XXX")
    with pytest.raises(AiError):
        _run(db, user, "get_stock_symbol", symbol="không phải mã")


def test_overview_and_signal_list_for_chat(db, user, feed, frozen_clock):
    _signal(db, user)
    _signal(db, user, feed_trade_id=6, status="skipped", symbol="FPT")
    r = _run(db, user, "get_stock_overview").result
    assert r["vnindex"] == {"gia_tri": 1659.55, "thay_doi_pct": 0.59}
    assert r["phien"] == {"trang_thai": "đang giao dịch", "dang_giao_dich": True}
    [bot] = r["bot_gia_lap"]
    assert (bot["ten"], bot["tai_san_vnd"], bot["lai_lo_vnd"]) == ("Chuyên gia (giả lập)", 10064521, 64521)
    assert bot["dang_giu"] == [
        {"ma": "FRT", "so_cp": 19, "gia_von_vnd": 157216, "gia_vnd": 160900, "lai_lo_pct": 2.34}
    ]
    assert [m["ma"] for m in r["tang_manh_nhat"]] == ["FRT", "ACB", "FPT"]
    assert [m["ma"] for m in r["giam_manh_nhat"]] == ["FPT", "ACB", "FRT"]
    assert r["tin_hieu_chua_quyet"] == 1 and r["danh_muc_that"]["dang_giu"] == []

    listed = _run(db, user, "list_stock_signals", status=None, symbol=None, limit=None).result["tin_hieu"]
    assert [s["ma"] for s in listed] == ["FRT"]  # mặc định chỉ tín hiệu chưa quyết
    everything = _run(db, user, "list_stock_signals", status="all", symbol="fpt", limit=100).result
    assert [s["trang_thai"] for s in everything["tin_hieu"]] == ["bo_qua"]


def test_tool_specs_follow_repo_rules():
    assert list(SPECS) == [
        "get_stock_overview",
        "get_stock_symbol",
        "list_stock_signals",
        "decide_stock_signal",
        "record_stock_trade",
        "record_stock_cash",
        "get_stock_portfolio",
        "set_stock_alert",
        "list_stock_alerts",
        "cancel_stock_alert",
        "get_crypto_overview",
    ]
    for spec in tools.TOOLS:
        assert spec.input_model.model_config.get("extra") == "forbid", spec.name
        schema = tool_definition(spec)["input_schema"]
        assert schema["additionalProperties"] is False
        lowered = spec.description.lower()
        if spec.name.endswith("_stock_alert") or spec.name == "list_stock_alerts":
            # Mốc canh giá: chỉ báo, không bán hộ, không khuyên mức giá, người dùng tự chọn mốc.
            assert "không bán hộ" in lowered and "không đặt lệnh" in lowered, spec.name
            assert "không khuyên mức giá" in lowered and "người dùng tự chọn mốc" in lowered, spec.name
            assert "lệnh điều kiện trên app công ty chứng khoán" in lowered, spec.name
        elif spec.name != "record_stock_cash":
            # Mô tả dặn model thuật lại, không khuyên; mọi con số lấy từ công cụ.
            assert "không khuyên mua bán" in lowered and "giả lập" in lowered, spec.name
            assert "người dùng tự quyết" in lowered and "mọi con số lấy từ công cụ" in lowered, spec.name
    for name in ("decide_stock_signal", "record_stock_trade", "record_stock_cash"):
        assert "không đặt lệnh" in SPECS[name].description or "không chuyển tiền" in SPECS[name].description


def test_crypto_overview_for_chat(db, user, feed):
    out = _run(db, user, "get_crypto_overview")
    r = out.result
    assert r["dang_chay"] is True and r["btc_1_gio_pct"] == -0.67
    assert r["tong"]["so_bot"] == 1 and r["tong"]["tai_san_usd"] == 97.37 and r["tong"]["lai_lo_pct"] == -2.63
    [bot] = r["bot_gia_lap"]
    assert bot["ten"] == "Sóng mới (giả lập)" and bot["dang_giu"] == ["QI"] and bot["lai_lo_pct"] == -2.63
    [trade] = r["lenh_gan_day"]
    assert (trade["bot"], trade["coin"], trade["chieu"], trade["so_tien_usd"]) == ("Sóng mới", "QI", "mua", 7.86)
    assert "không mua bán tiền ảo" in r["ghi_chu"] and out.actions[0]["screen"] == "crypto"
