"""QĐ-62: tài khoản người nhà. Chủ cấp, xem, khóa; người nhà phải đổi mật khẩu tạm, không chạm phần chỉ của chủ
(Claude trên VPS, Zalo, ERP, Google, gym, quản lý tài khoản), không thấy dữ liệu của chủ; mật khẩu tạm không lọt
sang AI."""

from datetime import UTC, datetime

from app.ai.registry import get_tool, get_tool_definitions
from app.ai.schemas import ToolContext

LOGIN = "/api/v1/auth/login"
OWNER = {"email": "dai.ca@example.com", "password": "matkhau-thu-123"}


def _bearer(client, creds):
    resp = client.post(LOGIN, json=creds)
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['data']['access_token']}"}


def _create_member(client, owner_h, username="methu"):
    resp = client.post("/api/v1/accounts", json={"name": "Mẹ", "username": username}, headers=owner_h)
    assert resp.status_code == 201, resp.text
    data = resp.json()["data"]
    return data["account"], data["temp_password"]


def test_member_must_change_temp_password_then_uses_own_space(client, user):
    owner_h = _bearer(client, OWNER)
    account, temp = _create_member(client, owner_h)
    assert account["role"] == "member" and account["must_change_password"]

    login = client.post(LOGIN, json={"email": "methu", "password": temp}).json()["data"]
    assert login["user"]["must_change_password"] and login["user"]["role"] == "member"
    member_h = {"Authorization": f"Bearer {login['access_token']}"}
    blocked = client.get("/api/v1/system/status", headers=member_h)
    assert blocked.status_code == 403 and blocked.json()["data"]["code"] == "PASSWORD_CHANGE_REQUIRED"
    assert client.get("/api/v1/auth/me", headers=member_h).status_code == 200

    # Chủ xem lại được mật khẩu tạm cho tới khi người kia tự đổi.
    shown = client.get(f"/api/v1/accounts/{account['id']}/temp-password", headers=owner_h).json()["data"]
    assert shown["temp_password"] == temp
    changed = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp, "new_password": "matkhau-cua-me-1"},
        headers=member_h,
    )
    assert changed.status_code == 200, changed.text
    gone = client.get(f"/api/v1/accounts/{account['id']}/temp-password", headers=owner_h).json()["data"]
    assert gone["temp_password"] is None

    status = client.get("/api/v1/system/status", headers=member_h).json()["data"]
    assert status["features"]["owner"] is False and status["features"]["claude_worker"] is False


def test_member_cannot_reach_owner_only_parts(client, user):
    owner_h = _bearer(client, OWNER)
    _account, temp = _create_member(client, owner_h)
    member_h = _bearer(client, {"email": "methu", "password": temp})
    client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp, "new_password": "matkhau-cua-me-1"},
        headers=member_h,
    )
    for path in ("/api/v1/accounts", "/api/v1/claude/jobs", "/api/v1/connectors", "/api/v1/google/status"):
        resp = client.get(path, headers=member_h)
        assert resp.status_code == 403, path
        assert resp.json()["data"]["code"] == "OWNER_ONLY"
    assert client.get("/api/v1/accounts", headers=owner_h).status_code == 200


def test_member_does_not_see_owner_chats(client, user):
    owner_h = _bearer(client, OWNER)
    created = client.post("/api/v1/chat/conversations", json={"title": "Lương thưởng"}, headers=owner_h)
    assert created.status_code == 201, created.text
    _account, temp = _create_member(client, owner_h)
    member_h = _bearer(client, {"email": "methu", "password": temp})
    client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp, "new_password": "matkhau-cua-me-1"},
        headers=member_h,
    )
    conv_id = created.json()["data"]["id"]
    assert client.get(f"/api/v1/chat/conversations/{conv_id}", headers=member_h).status_code == 404


def test_disable_logs_out_everywhere_and_blocks_login(client, user):
    owner_h = _bearer(client, OWNER)
    account, temp = _create_member(client, owner_h)
    tokens = client.post(LOGIN, json={"email": "methu", "password": temp}).json()["data"]

    listed = client.get("/api/v1/accounts", headers=owner_h).json()["data"]["items"]
    member = next(a for a in listed if a["id"] == account["id"])
    assert len(member["sessions"]) == 1  # chủ thấy người nhà đang đăng nhập ở đâu

    out = client.post(f"/api/v1/accounts/{account['id']}/disabled", json={"disabled": True}, headers=owner_h)
    assert out.status_code == 200 and out.json()["data"]["account"]["sessions"] == []
    again = client.post(LOGIN, json={"email": "methu", "password": temp})
    assert again.status_code == 403 and again.json()["data"]["code"] == "ACCOUNT_DISABLED"
    assert (
        client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]}).status_code
        == 401
    )
    old = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert old.status_code == 403

    client.post(f"/api/v1/accounts/{account['id']}/disabled", json={"disabled": False}, headers=owner_h)
    assert client.post(LOGIN, json={"email": "methu", "password": temp}).status_code == 200


def test_owner_cannot_be_disabled_and_owner_can_revoke_one_device(client, user):
    owner_h = _bearer(client, OWNER)
    resp = client.post(f"/api/v1/accounts/{user.user_id}/disabled", json={"disabled": True}, headers=owner_h)
    assert resp.status_code == 400
    account, temp = _create_member(client, owner_h)
    client.post(LOGIN, json={"email": "methu", "password": temp})
    listed = client.get("/api/v1/accounts", headers=owner_h).json()["data"]["items"]
    sid = next(a for a in listed if a["id"] == account["id"])["sessions"][0]["id"]
    assert client.delete(f"/api/v1/accounts/sessions/{sid}", headers=owner_h).status_code == 200
    listed = client.get("/api/v1/accounts", headers=owner_h).json()["data"]["items"]
    assert next(a for a in listed if a["id"] == account["id"])["sessions"] == []


def test_ai_tools_split_by_role_and_temp_password_never_reaches_ai(client, db, user):
    owner_names = {d["name"] for d in get_tool_definitions("owner")}
    member_names = {d["name"] for d in get_tool_definitions("member")}
    assert {"tao_tai_khoan", "khoa_tai_khoan"} <= owner_names
    assert "tao_tai_khoan" not in member_names and "giao_viec_claude" not in member_names
    assert "ghi_chi_tieu" in member_names or len(member_names) > 10
    assert get_tool("giao_viec_claude", "member") is None

    spec = get_tool("tao_tai_khoan", "owner")
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=datetime(2026, 12, 1, tzinfo=UTC))
    out = spec.run(ctx, spec.input_model(ten="Bé Na", ten_dang_nhap="bena", email=None))
    from app.core import accounts

    temp = accounts.reveal_temp_password(db, user.user_id, out.result["tai_khoan"]["id"])
    assert temp and temp not in repr(out.result) and temp not in repr(out.actions)
    assert out.actions[0]["screen"] == "settings_accounts"


def test_login_by_username_email_optional_and_unique(client, user):
    owner_h = _bearer(client, OWNER)
    account, temp = _create_member(client, owner_h, username="Chi.Hai")
    assert account["username"] == "chi.hai" and account["email"] is None
    assert client.post(LOGIN, json={"email": "CHI.HAI", "password": temp}).status_code == 200
    dup = client.post("/api/v1/accounts", json={"name": "Chị Hai 2", "username": "chi.hai"}, headers=owner_h)
    assert dup.status_code == 409
    bad = client.post("/api/v1/accounts", json={"name": "X", "username": "có dấu"}, headers=owner_h)
    assert bad.status_code == 400
    assert client.post(LOGIN, json=OWNER).status_code == 200  # chủ vẫn đăng nhập bằng email


def test_member_stops_at_monthly_ai_budget(client, user, monkeypatch):
    from app.core.config import get_settings

    owner_h = _bearer(client, OWNER)
    _account, temp = _create_member(client, owner_h)
    member_h = _bearer(client, {"email": "methu", "password": temp})
    client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp, "new_password": "matkhau-cua-me-1"},
        headers=member_h,
    )
    monkeypatch.setattr(get_settings(), "member_monthly_usd", 0.0)
    import uuid

    resp = client.post(
        "/api/v1/chat/messages",
        json={"text": "xin chào", "client_message_id": str(uuid.uuid4())},
        headers=member_h,
    )
    assert resp.status_code == 429 and resp.json()["data"]["code"] == "AI_BUDGET_EXCEEDED"
    status = client.get("/api/v1/chat/status", headers=member_h).json()["data"]
    assert status["monthly_limit_usd"] == 0.0


def test_gym_single_sign_on_link(client, user, monkeypatch):
    """QĐ-64: chủ liên kết tài khoản gym cho từng người; /gym-link trả link có vé ký đúng, sống ngắn."""
    import base64
    import hashlib
    import hmac
    import json

    from app.core.config import get_settings

    secret = "khoa-sso-thu-0123456789abcdef"
    monkeypatch.setattr(get_settings(), "gym_sso_secret", secret)
    owner_h = _bearer(client, OWNER)
    assert client.get("/api/v1/gym-link", headers=owner_h).json()["data"]["linked"] is False

    linked = client.put(f"/api/v1/accounts/{user.user_id}/gym", json={"gym_username": "Bao"}, headers=owner_h)
    assert linked.status_code == 200 and linked.json()["data"]["account"]["gym_username"] == "bao"
    data = client.get("/api/v1/gym-link", headers=owner_h).json()["data"]
    assert data["linked"] and data["url"].startswith("https://gym.baohuynh.io.vn/sso#t=")
    body, sig = data["url"].split("#t=")[1].split(".")
    pad = lambda s: s + "=" * (-len(s) % 4)  # noqa: E731
    expected = hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()
    assert base64.urlsafe_b64decode(pad(sig)) == expected
    payload = json.loads(base64.urlsafe_b64decode(pad(body)))
    assert payload["u"] == "bao" and 0 < payload["exp"] - __import__("time").time() <= 130

    # Người nhà không tự trỏ sang tài khoản gym nào được; chưa liên kết thì chỉ có link thường.
    account, temp = _create_member(client, owner_h)
    member_h = _bearer(client, {"email": "methu", "password": temp})
    client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp, "new_password": "matkhau-cua-me-1"},
        headers=member_h,
    )
    put = client.put(f"/api/v1/accounts/{account['id']}/gym", json={"gym_username": "bao"}, headers=member_h)
    assert put.status_code == 403
    assert client.get("/api/v1/gym-link", headers=member_h).json()["data"] == {
        "url": "https://gym.baohuynh.io.vn",
        "linked": False,
    }
