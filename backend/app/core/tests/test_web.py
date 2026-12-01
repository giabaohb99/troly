"""QĐ-61: bản web trên máy tính. Mã làm mới nằm trong cookie httpOnly (không trả trong JSON), trang web và api
chung một tên miền, đường dẫn /api lạ vẫn là 404 của api."""

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.web import mount_web

LOGIN = "/api/v1/auth/login"
REFRESH = "/api/v1/auth/refresh"
CREDS = {"email": "dai.ca@example.com", "password": "matkhau-thu-123"}


def _https_client():
    from app import main

    # Cookie Secure chỉ được gửi lại qua https.
    return TestClient(main.app, base_url="https://testserver")


def test_web_login_keeps_refresh_token_in_httponly_cookie(user):
    client = _https_client()
    resp = client.post(LOGIN, json={**CREDS, "web_cookie": True})
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert "refresh_token" not in data and data["access_token"]
    cookie = resp.headers["set-cookie"]
    assert "troly_rt=" in cookie and "HttpOnly" in cookie and "Secure" in cookie
    assert "samesite=strict" in cookie.lower() and "Path=/api/v1/auth" in cookie

    first = client.post(REFRESH, json={})
    assert first.status_code == 200 and "refresh_token" not in first.json()["data"]
    old = resp.cookies["troly_rt"]
    assert client.cookies["troly_rt"] != old  # cookie đã xoay

    access = first.json()["data"]["access_token"]
    out = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {access}"})
    assert out.status_code == 200 and "troly_rt" not in client.cookies
    assert client.post(REFRESH, json={}).status_code == 401


def test_refresh_without_token_or_cookie_is_401(client, user):
    assert client.post(REFRESH, json={}).status_code == 401


def test_android_login_unchanged(client, user):
    data = client.post(LOGIN, json=CREDS).json()["data"]
    assert data["refresh_token"]
    assert client.post(REFRESH, json={"refresh_token": data["refresh_token"]}).status_code == 200


def _web_app(tmp_path):
    (tmp_path / "assets").mkdir(parents=True)
    (tmp_path / "index.html").write_text("<html>trang</html>", encoding="utf-8")
    (tmp_path / "assets" / "app-abc.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path.parent / "bi-mat.txt").write_text("khong duoc lo", encoding="utf-8")
    app = FastAPI()

    @app.get("/api/v1/ping")
    def ping() -> dict:
        return {"ok": True}

    assert mount_web(app, str(tmp_path))
    return TestClient(app)


def test_serves_spa_routes_assets_and_keeps_api_404(tmp_path):
    client = _web_app(tmp_path / "web")
    home = client.get("/")
    assert home.status_code == 200 and "trang" in home.text
    assert "frame-ancestors 'none'" in home.headers["content-security-policy"]
    assert client.get("/lich/su-kien/3").text == home.text
    asset = client.get("/assets/app-abc.js")
    assert asset.status_code == 200 and "immutable" in asset.headers["cache-control"]
    assert client.get("/api/v1/ping").json() == {"ok": True}
    assert client.get("/api/v1/khong-co").status_code == 404
    assert "khong duoc lo" not in client.get("/..%2Fbi-mat.txt").text


def test_no_build_no_web(tmp_path):
    assert mount_web(FastAPI(), str(tmp_path)) is False
