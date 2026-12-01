"""QĐ-64: tài khoản gym liên kết với mỗi người dùng để đăng nhập một lần sang app gym.

Revision ID: 0026_gym_username
Revises: 0025_username_login
Create Date: 2026-12-01 16:00
"""

import sqlalchemy as sa

from alembic import op

revision = "0026_gym_username"
down_revision = "0025_username_login"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tab_user", sa.Column("gym_username", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("tab_user", "gym_username")
