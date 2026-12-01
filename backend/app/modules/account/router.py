"""API quản lý tài khoản (QĐ-62). Mọi đường /accounts chỉ chủ gọi được (app.core.accounts.OWNER_ONLY_PREFIXES)."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core import accounts, gym_sso
from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.context import UserContext
from app.core.db import get_session
from app.core.errors import ok
from app.core.models import User

router = APIRouter()


class CreateAccountIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    username: str = Field(min_length=3, max_length=30)
    email: str | None = Field(default=None, max_length=200)


class DisableIn(BaseModel):
    disabled: bool


class GymLinkIn(BaseModel):
    gym_username: str | None = Field(default=None, max_length=50)


@router.get("/accounts")
def get_accounts(
    user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"items": accounts.list_accounts(session, user.user_id)})


@router.post("/accounts", status_code=201)
def post_account(
    body: CreateAccountIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    account, password = accounts.create_member(
        session, user.user_id, body.name, body.username, body.email, user.timezone
    )
    return ok({"account": account, "temp_password": password}, "Đã tạo tài khoản.")


@router.get("/accounts/{account_id}/temp-password")
def get_temp_password(
    account_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"temp_password": accounts.reveal_temp_password(session, user.user_id, account_id)})


@router.post("/accounts/{account_id}/reset-password")
def post_reset_password(
    account_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    account, password = accounts.reset_password(session, user.user_id, account_id)
    return ok(
        {"account": account, "temp_password": password}, "Đã đặt mật khẩu tạm mới, các máy đã bị đăng xuất."
    )


@router.post("/accounts/{account_id}/disabled")
def post_disabled(
    account_id: int,
    body: DisableIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    account = accounts.set_disabled(session, user.user_id, account_id, body.disabled)
    return ok({"account": account}, "Đã khóa, mọi máy đã bị đăng xuất." if body.disabled else "Đã mở khóa.")


@router.delete("/accounts/sessions/{session_id}")
def delete_account_session(
    session_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    accounts.revoke_session(session, user.user_id, session_id)
    return ok(None, "Đã đăng xuất máy đó.")


@router.put("/accounts/{account_id}/gym")
def put_gym_link(
    account_id: int,
    body: GymLinkIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    account = accounts.set_gym_username(session, user.user_id, account_id, body.gym_username)
    return ok({"account": account}, "Đã lưu tài khoản gym.")


# Ai cũng gọi được (không nằm dưới /accounts): link mở app gym, có vé đăng nhập một lần nếu chủ đã liên kết.
@router.get("/gym-link")
def get_gym_link(
    user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    s = get_settings()
    gym_username = session.get(User, user.user_id).gym_username
    if not s.gym_sso_secret or not gym_username:
        return ok({"url": s.gym_public_url, "linked": False})
    return ok({"url": gym_sso.sso_url(s.gym_public_url, s.gym_sso_secret, gym_username), "linked": True})
