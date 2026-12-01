"""QĐ-63: đăng nhập bằng tên đăng nhập; email không bắt buộc với tài khoản người nhà.

Revision ID: 0025_username_login
Revises: 0024_user_roles
Create Date: 2026-12-01 14:00
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0025_username_login"
down_revision = "0024_user_roles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tab_user", sa.Column("username", postgresql.CITEXT(), nullable=True))
    op.create_unique_constraint(op.f("uq_tab_user_username"), "tab_user", ["username"])
    op.alter_column("tab_user", "email", existing_type=postgresql.CITEXT(), nullable=True)
    op.create_check_constraint(
        op.f("ck_tab_user_login"), "tab_user", "email IS NOT NULL OR username IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_tab_user_login"), "tab_user", type_="check")
    op.alter_column("tab_user", "email", existing_type=postgresql.CITEXT(), nullable=False)
    op.drop_constraint(op.f("uq_tab_user_username"), "tab_user", type_="unique")
    op.drop_column("tab_user", "username")
