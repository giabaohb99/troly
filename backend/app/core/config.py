"""Cấu hình đọc một lần từ biến môi trường của container (10 mục 3.6)."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore", case_sensitive=False)

    env: str = "dev"
    app_timezone: str = "Asia/Ho_Chi_Minh"
    cors_origins: str = "https://localhost,http://localhost:5190"
    log_level: str = "INFO"
    public_base_url: str = "http://localhost:8200"
    app_version: str = "dev"
    git_sha: str = "dev"

    database_url: str
    jwt_secret: str = ""
    jwt_access_minutes: int = 30
    jwt_refresh_days: int = 365
    # Bản build giao diện web (QĐ-61); không có thư mục thì không phục vụ trang web.
    web_dir: str = "/app/web"
    token_encryption_keys: str = ""

    anthropic_api_key: str = ""
    ai_model_chat: str = "claude-haiku-5-5"
    ai_model_extract: str = "claude-haiku-5-5"
    ai_model_smart: str = "claude-sonnet-5-5"
    ai_model_max: str = "claude-opus-5-5"
    ai_effort_chat: str = "low"
    # Tính cả phần cố định (lời dặn hệ thống + công cụ, khoảng 31K): 30K cũ làm phiên nào cũng nén mỗi lượt, chậm 5-11 giây.
    ai_compact_tokens: int = 80000
    ai_max_tool_rounds: int = 8
    ai_user_hourly_turns: int = 60
    ai_monthly_usd: float = 200.0
    ai_inbox_max_items: int = 200
    # Cờ tính năng dở (luật điều phối 25/11): mặc định tắt; tắt thì router, công cụ AI, duyệt, job của tính năng
    # không đăng ký (model và migration vẫn nạp). App đọc cờ ở GET /system/status để ẩn mục.
    feature_gym: bool = False
    feature_connectors: bool = False
    feature_zalo_bridge: bool = False
    feature_claude_worker: bool = False
    # Chi tiêu (đã xong, mặc định bật): tắt thì không có router, công cụ AI, thẻ Báo cáo và không đọc thông báo
    # ngân hàng thành khoản chi; dữ liệu cũ giữ nguyên, bật lại là dùng tiếp.
    feature_expense: bool = True
    # Claude Code trên VPS (QĐ-60): khóa nội bộ cho trình chạy lấy việc, báo kết quả.
    claude_worker_token: str = ""
    # zalo-bridge (QĐ-52, 50 mục 3.15): khóa nội bộ hai chiều; api gọi bridge và bridge đẩy sự kiện sang api.
    zalo_bridge_url: str = "http://zalo-bridge:3000"
    zalo_bridge_token: str = ""
    # App gym (QĐ-54): cửa chỉ đọc /api/integration/summary; khóa chỉ ở .env VPS và troly-secrets/gym.env.
    gym_base_url: str = ""
    gym_api_key: str = ""
    gym_username: str = ""
    # Chứng khoán: cổng số liệu chỉ đọc của bot giả lập (kho botgiaolap, /api/ck/feed). Trợ lý chỉ đọc số liệu
    # và giữ sổ lệnh người dùng tự ghi, không đặt lệnh thật. Khóa gửi ở header X-Integration-Key (trống thì bỏ).
    feature_stock: bool = False
    stock_feed_url: str = ""
    stock_feed_key: str = ""

    r2_account_id: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_endpoint: str = ""
    r2_bucket: str = "assistant"  # một bucket, chia tiền tố files/, backups/, releases/ (QĐ-31)
    r2_presign_seconds: int = 300
    # Link tải APK sống lâu hơn (người dùng mở màn cập nhật rồi mới bấm; lỗi thật 25/11 với 300 giây).
    r2_release_presign_seconds: int = 1800

    backup_weekday: int = 6
    backup_hour: int = 2
    backup_minute: int = 0
    backup_keep: int = 5

    worker_poll_seconds: int = 30
    worker_batch_size: int = 200

    inbox_retention_days: int = 180
    device_event_retention_days: int = 180
    third_party_chat_retention_days: int = 180
    chat_retention_days: int = 365
    client_log_retention_days: int = 30

    disk_warn_percent: int = 15
    disk_stop_percent: int = 8

    rate_login_per_15min: int = 10
    rate_device_events_per_min: int = 120
    rate_chat_per_min: int = 20
    # Hạn mức chi phí AI mỗi tháng của một tài khoản người nhà (QĐ-63, thay giới hạn 60 câu mỗi ngày của QĐ-62);
    # chạm mức thì trợ lý tạm ngưng tới đầu tháng sau. Chủ không bị chặn.
    member_monthly_usd: float = 30.0
    # Đăng nhập một lần sang app gym (QĐ-64): khóa chung, trùng SSO_SECRET trong .env của gymcanhan. Trống thì tắt.
    gym_sso_secret: str = ""
    gym_public_url: str = "https://gym.baohuynh.io.vn"
    rate_user_per_min: int = 300

    @property
    def is_prod(self) -> bool:
        return self.env == "prod"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def r2_endpoint_url(self) -> str:
        if self.r2_endpoint:
            return self.r2_endpoint
        return f"https://{self.r2_account_id}.r2.cloudflarestorage.com"


@lru_cache
def get_settings() -> Settings:
    return Settings()
