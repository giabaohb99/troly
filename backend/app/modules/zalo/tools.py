"""Công cụ AI của Zalo (QĐ-52, agent AI): bot soạn tin Zalo, tin chỉ đi khi người dùng bấm Duyệt.

Dùng `zalo.service.request_send` của agent kiến trúc: service tự tạo thẻ `send_zalo_message` và trả
`{pending_action}`; công cụ đổi thành hành động `confirm`. Duyệt xong `zalo/approvals.py` gửi. Module nạp sau cờ
FEATURE_ZALO_BRIDGE.
"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.ai import actions as act
from app.ai.schemas import ToolContext, ToolOutput, ToolSpec
from app.modules.zalo import service


class FindZaloContactInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(description="Tên người hoặc nhóm Zalo người dùng nói; gõ không dấu vẫn ra")


def run_find_contact(ctx: ToolContext, data: FindZaloContactInput) -> ToolOutput:
    hits = service.find_contacts(ctx.session, ctx.user, data.name)
    items = [
        {
            "conversation_key": h["conversation_key"],
            "ten": h["name"],
            "loai": "nhom" if h["conversation_key"].startswith("zalo:g:") else "nguoi",
            "da_nhan_tin": h["in_inbox"],
        }
        for h in hits
    ]
    result: dict = {"items": items}
    if not items:
        result["ghi_chu"] = "Không có ai tên này trong danh bạ Zalo và hộp tin; hỏi lại tên hiển thị trên Zalo."
    return ToolOutput(result=result, contains_third_party=bool(items))


class SendZaloInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    conversation_key: str = Field(
        description="Khóa cuộc trò chuyện Zalo lấy từ find_zalo_contact (zalo:u:<id> người, zalo:g:<id> nhóm); không đoán"
    )
    text: str = Field(description="Nội dung tin, đúng lời người dùng muốn gửi, ngắn gọn")


def run_send_zalo(ctx: ToolContext, data: SendZaloInput) -> ToolOutput:
    out = service.request_send(
        ctx.session,
        ctx.user,
        conversation_key=data.conversation_key.strip(),
        text=data.text,
        conversation_id=ctx.conversation_id,
    )
    pending = out["pending_action"]
    expires = pending["expires_at"]
    if isinstance(expires, str):
        expires = datetime.fromisoformat(expires)
    return ToolOutput(
        result={
            "trang_thai": "cho_duyet",
            "pending_action_id": pending["id"],
            "ghi_chu": "Đã soạn thẻ gửi Zalo; tin chỉ đi khi người dùng bấm Duyệt trên thẻ.",
        },
        actions=[
            act.confirm(
                pending_action_id=pending["id"],
                title=pending["title"],
                summary=pending["summary"],
                details=pending.get("details") or [],
                danger=bool(pending.get("danger")),
                expires_at=expires,
            )
        ],
    )


TOOLS = [
    ToolSpec(
        name="send_zalo_message",
        label="Đang soạn tin Zalo",
        description=(
            "Soạn tin Zalo gửi thay người dùng tới một người hoặc nhóm; luôn tạo thẻ duyệt, tin chỉ đi khi người dùng "
            "bấm Duyệt. Chỉ dùng khi người dùng nhờ gửi, nhắn, trả lời qua Zalo. Lấy conversation_key bằng "
            "find_zalo_contact trước. Đúng một người khớp và đã rõ ý cần nhắn thì gọi luôn, không hỏi xác nhận bằng "
            "lời vì thẻ chính là bước xác nhận; nhiều người khớp thì hỏi chọn ai, không thấy thì hỏi lại, không đoán."
        ),
        input_model=SendZaloInput,
        run=run_send_zalo,
        phase=5,
    ),
    ToolSpec(
        name="find_zalo_contact",
        label="Đang tìm người nhận Zalo",
        description=(
            "Tìm người hoặc nhóm trong danh bạ Zalo theo tên, trả conversation_key để gửi bằng send_zalo_message. "
            "Gọi ngay khi người dùng nhờ nhắn Zalo cho ai đó; không dùng list_inbox hay search_everything để tìm "
            "người nhận."
        ),
        input_model=FindZaloContactInput,
        run=run_find_contact,
        phase=5,
    ),
]
