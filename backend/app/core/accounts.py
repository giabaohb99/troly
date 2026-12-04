"""Tài khoản người nhà (QĐ-62): chủ (đại ca) cấp, xem, khóa tài khoản thành viên; chặn tính năng chỉ của chủ.

Thành viên chỉ dùng phần của riêng mình (chat, chi tiêu, lịch, việc, lịch trình, bộ nhớ, tệp). Không thấy Claude trên
VPS, Zalo, kết nối ERP, Google, báo cáo gym, chứng khoán, quản lý tài khoản. Chặn ở hai chỗ: đường dẫn api (`check_access`) và
danh sách công cụ AI (`app.ai.registry`, nhóm trong `OWNER_ONLY_GROUPS`).
"""

import re
import secrets

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core import clock
from app.core.errors import AppError, NotFoundError, ValidationError
from app.core.models import AuthSession, User
from app.core.security import decrypt_bound, encrypt_bound, hash_password

OWNER = "owner"
MEMBER = "member"

# Đường dẫn api chỉ chủ gọi được. Đường /internal/... của trình chạy dùng khóa riêng, không qua JWT.
OWNER_ONLY_PREFIXES = (
    "/api/v1/zalo",
    "/api/v1/claude",
    "/api/v1/connectors",
    "/api/v1/google",
    "/api/v1/reports/gym",
    "/api/v1/system/jobs",
    "/api/v1/accounts",
    "/api/v1/stock",
)
# Module có công cụ AI chỉ chủ dùng (tên trong registry.ENABLED_MODULES, ENABLED_INTEGRATIONS).
OWNER_ONLY_GROUPS = frozenset({"zalo", "claude_job", "connectors", "google", "gym", "account", "stock"})
# Đang dùng mật khẩu tạm thì chỉ được đổi mật khẩu, xem mình, đăng xuất.
PASSWORD_CHANGE_PATHS = ("/api/v1/auth/", "/api/v1/client-logs")

USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,29}$")
_TEMP_PROVIDER = "temp_password"
_TEMP_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


class OwnerOnly(AppError):
    status = 403
    code = "OWNER_ONLY"
    message = "Phần này chỉ chủ tài khoản dùng được."


class PasswordChangeRequired(AppError):
    status = 403
    code = "PASSWORD_CHANGE_REQUIRED"
    message = "Đổi mật khẩu tạm trước khi dùng tiếp."


class AccountDisabled(AppError):
    status = 403
    code = "ACCOUNT_DISABLED"
    message = "Tài khoản đã bị khóa, hỏi chủ tài khoản để mở lại."


def check_access(path: str, role: str, must_change_password: bool) -> None:
    if must_change_password and not path.startswith(PASSWORD_CHANGE_PATHS):
        raise PasswordChangeRequired()
    if role != OWNER and path.startswith(OWNER_ONLY_PREFIXES):
        raise OwnerOnly()


def group_allowed(group: str | None, role: str) -> bool:
    return role == OWNER or group not in OWNER_ONLY_GROUPS


def _require_owner(session: Session, owner_id: int) -> None:
    if session.scalar(select(User.role).where(User.id == owner_id)) != OWNER:
        raise OwnerOnly()


def _temp_password() -> str:
    # 10 ký tự dễ đọc (bỏ i, l, o, 0, 1), chia hai cụm cho dễ đọc qua điện thoại.
    raw = "".join(secrets.choice(_TEMP_ALPHABET) for _ in range(10))
    return f"{raw[:5]}-{raw[5:]}"


def _set_temp_password(user: User) -> str:
    password = _temp_password()
    user.password_hash = hash_password(password)
    user.must_change_password = True
    user.temp_password_enc, user.temp_password_key_version = encrypt_bound(user.id, _TEMP_PROVIDER, password)
    return password


def clear_temp_password(user: User) -> None:
    user.must_change_password = False
    user.temp_password_enc = None
    user.temp_password_key_version = None


def _revoke_all(session: Session, user_id: int) -> int:
    result = session.execute(
        update(AuthSession)
        .where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=clock.now())
    )
    return result.rowcount or 0


def _member(session: Session, account_id: int) -> User:
    user = session.get(User, account_id)
    if user is None:
        raise NotFoundError("Không có tài khoản này.")
    return user


def serialize_account(session: Session, user: User) -> dict:
    active = session.scalars(
        select(AuthSession)
        .where(
            AuthSession.user_id == user.id,
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > clock.now(),
        )
        .order_by(func.coalesce(AuthSession.last_used_at, AuthSession.created_at).desc())
    ).all()
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "username": user.username,
        "gym_username": user.gym_username,
        "role": user.role,
        "disabled": user.disabled_at is not None,
        "must_change_password": user.must_change_password,
        "last_login_at": user.last_login_at,
        "created_at": user.created_at,
        "sessions": [
            {
                "id": s.id,
                "label": s.label or "Không rõ máy",
                "created_at": s.created_at,
                "last_used_at": s.last_used_at,
            }
            for s in active
        ],
    }


def list_accounts(session: Session, owner_id: int) -> list[dict]:
    _require_owner(session, owner_id)
    users = session.scalars(select(User).order_by(User.id)).all()
    return [serialize_account(session, u) for u in users]


def create_member(
    session: Session, owner_id: int, name: str, username: str, email: str | None, timezone: str
) -> tuple[dict, str]:
    """Cấp tài khoản thành viên, đăng nhập bằng tên đăng nhập (email không bắt buộc, QĐ-63).
    Trả (tài khoản, mật khẩu tạm); mật khẩu tạm không bao giờ đưa cho AI."""
    _require_owner(session, owner_id)
    name, username = name.strip(), username.strip().lower()
    email = (email or "").strip().lower() or None
    if not name or len(name) > 80:
        raise ValidationError(fields={"name": "Tên từ 1 tới 80 ký tự."})
    if not USERNAME_RE.match(username):
        raise ValidationError(
            fields={
                "username": "Tên đăng nhập 3 tới 30 ký tự: chữ không dấu, số, dấu chấm, gạch dưới, gạch ngang."
            }
        )
    if email is not None and ("@" not in email or len(email) > 200 or " " in email):
        raise ValidationError(fields={"email": "Email chưa đúng."})
    if session.scalar(select(User.id).where(User.username == username)) is not None:
        raise AppError("Tên đăng nhập này đã có người dùng.", code="CONFLICT", status=409)
    if email is not None and session.scalar(select(User.id).where(User.email == email)) is not None:
        raise AppError("Email này đã có tài khoản.", code="CONFLICT", status=409)
    user = User(name=name, username=username, email=email, password_hash="!", timezone=timezone, role=MEMBER)
    session.add(user)
    session.flush()
    password = _set_temp_password(user)
    session.flush()
    return serialize_account(session, user), password


def reveal_temp_password(session: Session, owner_id: int, account_id: int) -> str | None:
    """Mật khẩu tạm còn hiệu lực (người kia chưa tự đổi); đã đổi thì None."""
    _require_owner(session, owner_id)
    user = _member(session, account_id)
    if not user.must_change_password or user.temp_password_enc is None:
        return None
    return decrypt_bound(user.id, _TEMP_PROVIDER, user.temp_password_enc, user.temp_password_key_version or 0)


def reset_password(session: Session, owner_id: int, account_id: int) -> tuple[dict, str]:
    _require_owner(session, owner_id)
    user = _member(session, account_id)
    if user.role == OWNER:
        raise ValidationError("Không đặt lại mật khẩu của chủ ở đây; chủ tự đổi trong Cài đặt.")
    password = _set_temp_password(user)
    _revoke_all(session, user.id)
    session.flush()
    return serialize_account(session, user), password


def set_disabled(session: Session, owner_id: int, account_id: int, disabled: bool) -> dict:
    """Khóa thì đăng xuất mọi máy ngay; mở khóa thì người kia đăng nhập lại như cũ."""
    _require_owner(session, owner_id)
    user = _member(session, account_id)
    if user.role == OWNER:
        raise ValidationError("Không khóa được tài khoản chủ.")
    if disabled:
        user.disabled_at = user.disabled_at or clock.now()
        _revoke_all(session, user.id)
    else:
        user.disabled_at = None
    session.flush()
    return serialize_account(session, user)


def revoke_session(session: Session, owner_id: int, session_id: int) -> None:
    """Đăng xuất một máy hoặc trình duyệt của bất kỳ tài khoản nào."""
    _require_owner(session, owner_id)
    result = session.execute(
        update(AuthSession)
        .where(AuthSession.id == session_id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=clock.now())
    )
    if result.rowcount == 0:
        raise NotFoundError("Phiên này không còn.")


def find_account(session: Session, owner_id: int, key: str) -> dict:
    """Tìm theo tên đăng nhập, email hoặc tên (không phân biệt hoa thường) cho công cụ AI."""
    _require_owner(session, owner_id)
    key = key.strip().lower()
    users = session.scalars(select(User).order_by(User.id)).all()

    def keys(u: User) -> list[str]:
        return [k.lower() for k in (u.username, u.email, u.name) if k]

    exact = [u for u in users if key in keys(u)]
    if not exact:
        exact = [u for u in users if key and any(key in k for k in keys(u))]
    if not exact:
        raise NotFoundError(f"Không thấy tài khoản nào khớp {key}.")
    if len(exact) > 1:
        raise ValidationError(f"Có {len(exact)} tài khoản khớp, nói rõ tên đăng nhập.")
    return serialize_account(session, exact[0])


GYM_USERNAME_RE = re.compile(r"^[a-z0-9._-]{1,50}$")


def set_gym_username(session: Session, owner_id: int, account_id: int, gym_username: str | None) -> dict:
    """Liên kết tài khoản với một tài khoản bên app gym (QĐ-64). Trống thì gỡ liên kết."""
    _require_owner(session, owner_id)
    user = _member(session, account_id)
    value = (gym_username or "").strip().lower() or None
    if value is not None and not GYM_USERNAME_RE.match(value):
        raise ValidationError(
            fields={"gym_username": "Tên đăng nhập gym chỉ gồm chữ không dấu, số, dấu chấm, gạch."}
        )
    user.gym_username = value
    session.flush()
    return serialize_account(session, user)
