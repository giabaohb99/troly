"""Chứng khoán: mốc canh giá người dùng đặt cho một mã (tab_stock_alert): dừng lỗ, chốt lời, bám đỉnh. Trợ lý chỉ
báo khi giá chạm mốc, không đặt lệnh.

Revision ID: 0031_stock_alert
Revises: 0030_stock
Create Date: 2026-12-04 16:00
"""

from alembic import op

revision = "0031_stock_alert"
down_revision = "0030_stock"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE tab_stock_alert (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES tab_user(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            symbol text NOT NULL,
            kind text NOT NULL CONSTRAINT ck_tab_stock_alert_kind
                CHECK (kind IN ('stop_loss','take_profit','trailing')),
            price_vnd bigint,
            start_price_vnd bigint,
            trail_pct numeric(5,2),
            peak_price_vnd bigint,
            status text NOT NULL DEFAULT 'active' CONSTRAINT ck_tab_stock_alert_status
                CHECK (status IN ('active','triggered','cancelled')),
            triggered_at timestamptz,
            triggered_price_vnd bigint,
            signal_id bigint CONSTRAINT fk_tab_stock_alert_signal_id_tab_stock_signal
                REFERENCES tab_stock_signal(id) ON DELETE SET NULL,
            note text CONSTRAINT ck_tab_stock_alert_note_len CHECK (note IS NULL OR char_length(note) <= 500),
            CONSTRAINT ck_tab_stock_alert_shape CHECK (
                (kind IN ('stop_loss','take_profit') AND price_vnd > 0)
                OR (kind = 'trailing' AND start_price_vnd > 0 AND trail_pct >= 1 AND trail_pct <= 50)
            )
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_stock_alert_user_id ON tab_stock_alert (user_id)")
    op.execute("CREATE INDEX ix_tab_stock_alert_user_status ON tab_stock_alert (user_id, status, id)")
    op.execute(
        "CREATE UNIQUE INDEX uq_tab_stock_alert_active ON tab_stock_alert (user_id, symbol, kind) "
        "WHERE status = 'active'"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS tab_stock_alert")
