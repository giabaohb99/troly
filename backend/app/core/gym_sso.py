"""Vé đăng nhập một lần sang app gym (QĐ-64). Cùng định dạng với gymcanhan/server/src/sso.js:
base64url(JSON {u, exp, n}).base64url(HMAC-SHA256(khóa chung, phần JSON)). Vé sống 120 giây, dùng một lần."""

import base64
import hashlib
import hmac
import json
import secrets

from app.core import clock

TTL_SECONDS = 120


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def sign_token(secret: str, gym_username: str, ttl: int = TTL_SECONDS) -> str:
    payload = {"u": gym_username, "exp": int(clock.now().timestamp()) + ttl, "n": secrets.token_urlsafe(16)}
    body = _b64url(json.dumps(payload, separators=(",", ":")).encode())
    sig = hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()
    return f"{body}.{_b64url(sig)}"


def sso_url(base_url: str, secret: str, gym_username: str) -> str:
    # Vé nằm sau dấu # nên trình duyệt không gửi lên máy chủ, không vào log.
    return f"{base_url.rstrip('/')}/sso#t={sign_token(secret, gym_username)}"
