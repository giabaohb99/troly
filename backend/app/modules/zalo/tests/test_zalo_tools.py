"""Công cụ send_zalo_message (QĐ-52, agent AI): chỉ tạo thẻ duyệt; duyệt xong mới gửi (cầu Zalo giả)."""

from datetime import UTC, datetime

import pytest

from app.ai.schemas import ToolContext
from app.core.context import UserContext
from app.modules.chat import service as chat_service
from app.modules.zalo import tools
from app.modules.zalo.tests.test_zalo import fake, msg, post_events  # noqa: F401 - fixture dùng chung


def _call(db, user, tool="send_zalo_message", **data):
    spec = next(t for t in tools.TOOLS if t.name == tool)
    ctx = ToolContext(
        session=db,
        user=UserContext(user_id=user.user_id, timezone=user.timezone),
        conversation_id=None,
        now=datetime(2026, 11, 25, 3, tzinfo=UTC),
    )
    return spec.run(ctx, spec.input_model.model_validate(data))


def test_tool_creates_card_and_sends_only_after_approval(client, db, user, fake):  # noqa: F811
    post_events(client, [msg("1")])
    out = _call(db, user, conversation_key="zalo:u:u-lan", text="Dạ mai em tới")
    assert out.result["trang_thai"] == "cho_duyet" and fake.sent() == []
    card = out.actions[0]
    assert card["type"] == "confirm" and card["pending_action_id"] == out.result["pending_action_id"]
    assert {"label": "Gửi tới", "value": "Lan"} in card["details"]
    u = UserContext(user_id=user.user_id, timezone=user.timezone)
    chat_service.decide_action(db, u, card["pending_action_id"], approve=True)
    assert fake.sent()[-1]["text"] == "Dạ mai em tới"


def test_tool_rejects_partial_conversation_key(db, user, fake):  # noqa: F811
    with pytest.raises(Exception) as exc:
        _call(db, user, conversation_key="Lan", text="chào")
    assert getattr(exc.value, "code", "") == "VALIDATION_ERROR" and fake.sent() == []


def _find(db, user, name):
    return _call(db, user, "find_zalo_contact", name=name).result


def test_find_contact_reads_friend_list_and_inbox(client, db, user, fake):  # noqa: F811
    fake.contacts = [
        {"thread_id": "7", "thread_type": "user", "name": "Bảo Huỳnh", "avatar": None},
        {"thread_id": "8", "thread_type": "user", "name": "Huỳnh Gia Bảo", "avatar": None},
        {"thread_id": "g1", "thread_type": "group", "name": "Nhà mình", "avatar": None},
    ]
    # Có tên khớp hẳn thì chỉ trả tên đó, dù chưa từng nhắn trong hộp tin.
    out = _find(db, user, "bao huynh")
    assert [(i["conversation_key"], i["ten"], i["loai"]) for i in out["items"]] == [
        ("zalo:u:7", "Bảo Huỳnh", "nguoi")
    ]
    # Không khớp hẳn thì trả mọi tên có đủ các chữ.
    assert {i["conversation_key"] for i in _find(db, user, "huỳnh")["items"]} == {"zalo:u:7", "zalo:u:8"}
    # Người lạ không có trong danh bạ nhưng đã nhắn thì vẫn thấy.
    post_events(client, [msg("1")])
    assert [i["conversation_key"] for i in _find(db, user, "Lan")["items"]] == ["zalo:u:u-lan"]
    none = _find(db, user, "Tèo")
    assert none["items"] == [] and "ghi_chu" in none


def test_card_names_recipient_from_friend_list_or_refuses(db, user, fake):  # noqa: F811
    fake.contacts = [{"thread_id": "7", "thread_type": "user", "name": "Bảo Huỳnh", "avatar": None}]
    card = _call(db, user, conversation_key="zalo:u:7", text="Trưa đi ăn cơm 12h nhé").actions[0]
    assert {"label": "Gửi tới", "value": "Bảo Huỳnh"} in card["details"]
    # Không biết là ai thì không ra thẻ ghi chung chung.
    with pytest.raises(Exception) as exc:
        _call(db, user, conversation_key="zalo:u:999", text="chào")
    assert getattr(exc.value, "code", "") == "VALIDATION_ERROR" and fake.sent() == []
