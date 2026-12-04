from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UserOwnedMixin


class StockSignal(UserOwnedMixin, Base):
    """Tín hiệu: một lệnh của bot giả lập (cổng số liệu `/trades`) chờ người dùng quyết có làm theo hay không.

    `feed_trade_id` là id lệnh bên bot, duy nhất theo người dùng nên đồng bộ lại không trùng. `pnl_vnd` chỉ có ở
    lệnh bán của bot. `trade_id` trỏ lệnh thật người dùng ghi khi bấm *Đã làm theo*.
    """

    __tablename__ = "tab_stock_signal"
    __table_args__ = (
        CheckConstraint("side IN ('buy','sell')", name="side"),
        CheckConstraint("status IN ('new','followed','skipped','expired')", name="status"),
        UniqueConstraint("user_id", "feed_trade_id", name="uq_tab_stock_signal_user_id_feed_trade_id"),
        Index("ix_tab_stock_signal_user_status", "user_id", "status", "id"),
        Index("ix_tab_stock_signal_user_symbol", "user_id", "symbol", "id"),
    )

    feed_trade_id: Mapped[int] = mapped_column(BigInteger)
    bot_id: Mapped[str] = mapped_column(Text)
    bot_name: Mapped[str] = mapped_column(Text)
    symbol: Mapped[str] = mapped_column(Text)
    side: Mapped[str] = mapped_column(Text)
    shares: Mapped[int | None] = mapped_column(BigInteger)
    price_vnd: Mapped[int | None] = mapped_column(BigInteger)
    amount_vnd: Mapped[int] = mapped_column(BigInteger)
    pnl_vnd: Mapped[int | None] = mapped_column(BigInteger)
    reason: Mapped[str] = mapped_column(Text, server_default="")
    traded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sellable_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    guard: Mapped[dict | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(Text, server_default="new")
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    trade_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_stock_trade.id", ondelete="SET NULL", use_alter=True)
    )


class StockTrade(UserOwnedMixin, Base):
    """Sổ lệnh thật: lệnh người dùng tự đặt trên app công ty chứng khoán rồi ghi lại. Trợ lý không đặt lệnh."""

    __tablename__ = "tab_stock_trade"
    __table_args__ = (
        CheckConstraint("side IN ('buy','sell')", name="side"),
        CheckConstraint("shares > 0", name="shares_positive"),
        CheckConstraint("price_vnd > 0", name="price_positive"),
        CheckConstraint("fee_vnd >= 0", name="fee_not_negative"),
        CheckConstraint("note IS NULL OR char_length(note) <= 500", name="note_len"),
        Index("ix_tab_stock_trade_user_traded", "user_id", "traded_at", "id"),
    )

    symbol: Mapped[str] = mapped_column(Text)
    side: Mapped[str] = mapped_column(Text)
    shares: Mapped[int] = mapped_column(BigInteger)
    price_vnd: Mapped[int] = mapped_column(BigInteger)
    fee_vnd: Mapped[int] = mapped_column(BigInteger, server_default="0")
    traded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    signal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_stock_signal.id", ondelete="SET NULL")
    )
    note: Mapped[str | None] = mapped_column(Text)


class StockCash(UserOwnedMixin, Base):
    """Nạp, rút tiền của tài khoản chứng khoán thật (người dùng tự ghi)."""

    __tablename__ = "tab_stock_cash"
    __table_args__ = (
        CheckConstraint("kind IN ('deposit','withdraw')", name="kind"),
        CheckConstraint("amount_vnd > 0", name="amount_positive"),
        CheckConstraint("note IS NULL OR char_length(note) <= 500", name="note_len"),
        Index("ix_tab_stock_cash_user_happened", "user_id", "happened_at", "id"),
    )

    kind: Mapped[str] = mapped_column(Text)
    amount_vnd: Mapped[int] = mapped_column(BigInteger)
    happened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)


class StockAlert(UserOwnedMixin, Base):
    """Mốc canh giá người dùng đặt cho một mã: trợ lý chỉ báo vào chat khi giá chạm mốc, không đặt lệnh.

    `stop_loss` chạm khi giá <= `price_vnd`; `take_profit` chạm khi giá >= `price_vnd`; `trailing` nhớ
    `peak_price_vnd` (giá cao nhất thấy được từ lúc đặt), đỉnh đạt `start_price_vnd` thì bắt đầu bám và chạm khi
    giá rơi `trail_pct` phần trăm từ đỉnh. Mỗi mã mỗi loại chỉ một mốc `active` (chỉ mục duy nhất một phần).
    `signal_id` trỏ tín hiệu khi mốc sinh ra lúc người dùng bấm *Đã làm theo*.
    """

    __tablename__ = "tab_stock_alert"
    __table_args__ = (
        CheckConstraint("kind IN ('stop_loss','take_profit','trailing')", name="kind"),
        CheckConstraint("status IN ('active','triggered','cancelled')", name="status"),
        CheckConstraint(
            "(kind IN ('stop_loss','take_profit') AND price_vnd > 0) OR "
            "(kind = 'trailing' AND start_price_vnd > 0 AND trail_pct >= 1 AND trail_pct <= 50)",
            name="shape",
        ),
        CheckConstraint("note IS NULL OR char_length(note) <= 500", name="note_len"),
        Index(
            "uq_tab_stock_alert_active",
            "user_id",
            "symbol",
            "kind",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
        Index("ix_tab_stock_alert_user_status", "user_id", "status", "id"),
    )

    symbol: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    price_vnd: Mapped[int | None] = mapped_column(BigInteger)
    start_price_vnd: Mapped[int | None] = mapped_column(BigInteger)
    trail_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    peak_price_vnd: Mapped[int | None] = mapped_column(BigInteger)
    status: Mapped[str] = mapped_column(Text, server_default="active")
    triggered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    triggered_price_vnd: Mapped[int | None] = mapped_column(BigInteger)
    signal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tab_stock_signal.id", ondelete="SET NULL")
    )
    note: Mapped[str | None] = mapped_column(Text)
