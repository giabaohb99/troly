"""Chứng khoán: tín hiệu từ lệnh của bot giả lập (tab_stock_signal), sổ lệnh thật người dùng tự ghi
(tab_stock_trade), nạp rút tiền (tab_stock_cash).

Revision ID: 0030_stock
Revises: 0029_book_cover
Create Date: 2026-12-04 10:00
"""

from alembic import op

revision = "0030_stock"
down_revision = "0029_book_cover"
branch_labels = None
depends_on = None

COMMON = """
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES tab_user(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
"""


def upgrade() -> None:
    op.execute(
        f"""
        CREATE TABLE tab_stock_trade ({COMMON},
            symbol text NOT NULL,
            side text NOT NULL CONSTRAINT ck_tab_stock_trade_side CHECK (side IN ('buy','sell')),
            shares bigint NOT NULL CONSTRAINT ck_tab_stock_trade_shares_positive CHECK (shares > 0),
            price_vnd bigint NOT NULL CONSTRAINT ck_tab_stock_trade_price_positive CHECK (price_vnd > 0),
            fee_vnd bigint NOT NULL DEFAULT 0
                CONSTRAINT ck_tab_stock_trade_fee_not_negative CHECK (fee_vnd >= 0),
            traded_at timestamptz NOT NULL,
            signal_id bigint,
            note text CONSTRAINT ck_tab_stock_trade_note_len CHECK (note IS NULL OR char_length(note) <= 500)
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_stock_trade_user_id ON tab_stock_trade (user_id)")
    op.execute("CREATE INDEX ix_tab_stock_trade_user_traded ON tab_stock_trade (user_id, traded_at, id)")
    op.execute(
        f"""
        CREATE TABLE tab_stock_signal ({COMMON},
            feed_trade_id bigint NOT NULL,
            bot_id text NOT NULL,
            bot_name text NOT NULL,
            symbol text NOT NULL,
            side text NOT NULL CONSTRAINT ck_tab_stock_signal_side CHECK (side IN ('buy','sell')),
            shares bigint,
            price_vnd bigint,
            amount_vnd bigint NOT NULL,
            pnl_vnd bigint,
            reason text NOT NULL DEFAULT '',
            traded_at timestamptz NOT NULL,
            sellable_at timestamptz,
            guard jsonb,
            status text NOT NULL DEFAULT 'new' CONSTRAINT ck_tab_stock_signal_status
                CHECK (status IN ('new','followed','skipped','expired')),
            decided_at timestamptz,
            trade_id bigint CONSTRAINT fk_tab_stock_signal_trade_id_tab_stock_trade
                REFERENCES tab_stock_trade(id) ON DELETE SET NULL,
            CONSTRAINT uq_tab_stock_signal_user_id_feed_trade_id UNIQUE (user_id, feed_trade_id)
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_stock_signal_user_id ON tab_stock_signal (user_id)")
    op.execute("CREATE INDEX ix_tab_stock_signal_user_status ON tab_stock_signal (user_id, status, id)")
    op.execute("CREATE INDEX ix_tab_stock_signal_user_symbol ON tab_stock_signal (user_id, symbol, id)")
    op.execute(
        "ALTER TABLE tab_stock_trade ADD CONSTRAINT fk_tab_stock_trade_signal_id_tab_stock_signal "
        "FOREIGN KEY (signal_id) REFERENCES tab_stock_signal(id) ON DELETE SET NULL"
    )
    op.execute(
        f"""
        CREATE TABLE tab_stock_cash ({COMMON},
            kind text NOT NULL CONSTRAINT ck_tab_stock_cash_kind CHECK (kind IN ('deposit','withdraw')),
            amount_vnd bigint NOT NULL CONSTRAINT ck_tab_stock_cash_amount_positive CHECK (amount_vnd > 0),
            happened_at timestamptz NOT NULL,
            note text CONSTRAINT ck_tab_stock_cash_note_len CHECK (note IS NULL OR char_length(note) <= 500)
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_stock_cash_user_id ON tab_stock_cash (user_id)")
    op.execute("CREATE INDEX ix_tab_stock_cash_user_happened ON tab_stock_cash (user_id, happened_at, id)")


def downgrade() -> None:
    op.execute(
        "ALTER TABLE tab_stock_trade DROP CONSTRAINT IF EXISTS fk_tab_stock_trade_signal_id_tab_stock_signal"
    )
    op.execute("DROP TABLE IF EXISTS tab_stock_cash")
    op.execute("DROP TABLE IF EXISTS tab_stock_signal")
    op.execute("DROP TABLE IF EXISTS tab_stock_trade")
