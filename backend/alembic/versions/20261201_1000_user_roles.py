"""QĐ-62: tài khoản người nhà. Vai chủ / thành viên, bắt đổi mật khẩu tạm, khóa tài khoản.

Revision ID: 0024_user_roles
Revises: 0023_claude_job_files
Create Date: 2026-12-01 10:00
"""

import sqlalchemy as sa

from alembic import op

revision = "0024_user_roles"
down_revision = "0023_claude_job_files"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tab_user", sa.Column("role", sa.Text(), server_default="owner", nullable=False))
    op.add_column(
        "tab_user", sa.Column("must_change_password", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    op.add_column("tab_user", sa.Column("disabled_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("tab_user", sa.Column("temp_password_enc", sa.LargeBinary(), nullable=True))
    op.add_column("tab_user", sa.Column("temp_password_key_version", sa.SmallInteger(), nullable=True))
    op.create_check_constraint("ck_tab_user_role", "tab_user", "role IN ('owner', 'member')")


def downgrade() -> None:
    op.drop_constraint("ck_tab_user_role", "tab_user", type_="check")
    op.drop_column("tab_user", "temp_password_key_version")
    op.drop_column("tab_user", "temp_password_enc")
    op.drop_column("tab_user", "disabled_at")
    op.drop_column("tab_user", "must_change_password")
    op.drop_column("tab_user", "role")
