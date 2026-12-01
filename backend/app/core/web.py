"""Giao diện web cho máy tính (QĐ-61): api phục vụ luôn bản build của app/ ở cùng tên miền, khỏi CORS.

Thư mục bản build do scripts/deploy.sh chép vào backend/web trước khi dựng ảnh (không nằm trong git).
Không có thư mục thì bỏ qua: api chạy như cũ, chỉ không có trang web.
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response

# Trang nhúng được app gym (mục Tập gym) và video YouTube; ảnh và tệp tải từ R2 qua link ký sẵn (https).
# Kho sách (QĐ-65): pdf.js giải mã ảnh JBIG2, JPEG 2000 (sách quét) bằng WebAssembly, tệp .wasm cùng tên miền;
# 'wasm-unsafe-eval' chỉ cho biên dịch WebAssembly, không mở eval của JavaScript.
CSP = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "worker-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob: https:",
        "font-src 'self' data:",
        "connect-src 'self' https:",
        "frame-src https://gym.baohuynh.io.vn https://www.youtube-nocookie.com https://www.youtube.com",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
    ]
)

HTML_HEADERS = {
    "Content-Security-Policy": CSP,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
}
# Tệp trong assets/ có mã băm trong tên, đổi nội dung là đổi tên: giữ lâu được.
ASSET_CACHE = "public, max-age=31536000, immutable"


def mount_web(app: FastAPI, web_dir: str) -> bool:
    root = Path(web_dir).resolve()
    index = root / "index.html"
    if not index.is_file():
        return False

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def read_web(path: str, request: Request) -> Response:
        # /api/... không khớp route nào thì vẫn là 404 JSON của api, không trả trang web.
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404)
        target = (root / path).resolve()
        if path and target.is_file() and target.is_relative_to(root):
            headers = (
                {"Cache-Control": ASSET_CACHE}
                if path.startswith("assets/")
                else {"Cache-Control": "no-cache"}
            )
            headers["X-Content-Type-Options"] = "nosniff"
            return FileResponse(target, headers=headers)
        # Đường dẫn của app (/, /lich, /?phien=3...): trả index.html để react-router lo.
        return FileResponse(index, media_type="text/html", headers=HTML_HEADERS)

    return True
