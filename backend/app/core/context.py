"""Ngữ cảnh người gọi, truyền từ router xuống service và công cụ AI."""

from dataclasses import dataclass


@dataclass(frozen=True)
class UserContext:
    user_id: int
    timezone: str
    # QĐ-62: "owner" hoặc "member". Mặc định chủ để mã cũ và bài kiểm không phải truyền.
    role: str = "owner"

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"


@dataclass(frozen=True)
class DeviceContext:
    device_id: int
    user_id: int
    timezone: str
    role: str = "owner"

    @property
    def user(self) -> UserContext:
        return UserContext(user_id=self.user_id, timezone=self.timezone, role=self.role)
