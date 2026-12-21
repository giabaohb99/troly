"""Agent con (QĐ-76): lịch, thẻ duyệt, lượt chạy VPS và trợ lý, cô lập theo người dùng."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.ai import client as ai_client
from app.ai.schemas import ToolContext
from app.ai.tests.fake_claude import FakeClaude, text_reply
from app.core import clock
from app.core.auth import hash_password
from app.core.context import UserContext
from app.core.errors import NotFoundError, ValidationError
from app.core.models import User
from app.modules.agent import jobs, service, tools
from app.modules.chat.models import Message
from app.modules.claude_job import service as claude_job_service
from app.modules.claude_job.models import ClaudeJob

NOW = datetime(2026, 12, 21, 1, 0, tzinfo=UTC)  # 08:00 thứ Hai 21/12 giờ Việt Nam
TZ = "Asia/Ho_Chi_Minh"


@pytest.fixture(autouse=True)
def _clock(request, monkeypatch):
    if "auth_client" in request.fixturenames:
        return  # API đi qua đăng nhập thật, giữ giờ thật
    monkeypatch.setattr(clock, "now", lambda: NOW)


def _ctx(db, user):
    return ToolContext(session=db, user=user, conversation_id=None, now=NOW)


def _create(db, user, **kw):
    data = {
        "name": "Trực server",
        "instructions": "Kiểm tra docker ps, dung lượng đĩa, log lỗi 24 giờ; báo ngắn.",
        "executor": "vps",
        "schedule": {"kind": "daily", "at_time": "07:00"},
    } | kw
    return service.create_agent(db, user, data)


def test_daily_schedule_runs_next_day_when_time_passed():
    s = service.clean_schedule("daily", "7:00", None, None)
    assert s["at_time"] == "07:00"
    assert service.next_run(s, NOW, TZ) == datetime(2026, 12, 22, 0, 0, tzinfo=UTC)  # 07:00 thứ Ba
    later = service.clean_schedule("daily", "09:30", [], None)
    assert service.next_run(later, NOW, TZ) == datetime(2026, 12, 21, 2, 30, tzinfo=UTC)


def test_weekday_and_interval_schedule():
    friday = service.clean_schedule("daily", "07:00", [4], None)
    assert service.next_run(friday, NOW, TZ) == datetime(2026, 12, 25, 0, 0, tzinfo=UTC)
    assert service.describe_schedule(friday) == "Thứ Sáu lúc 07:00"
    every = service.clean_schedule("interval", None, None, 6)
    assert service.next_run(every, NOW, TZ) == NOW + timedelta(hours=6)
    assert service.next_run(service.clean_schedule("manual", None, None, None), NOW, TZ) is None
    with pytest.raises(ValidationError):
        service.clean_schedule("daily", "25:00", None, None)
    with pytest.raises(ValidationError):
        service.clean_schedule("interval", None, None, 0)


def test_create_goes_through_approval_card(db, user):
    ctx = _ctx(db, user)
    data = tools.CreateAgentInput(
        name="Tin vàng",
        instructions="Tra giá vàng SJC, so với hôm qua, báo một đoạn.",
        executor="tro_ly",
        schedule=tools.ScheduleInput(kind="daily", at_time="07:30", weekdays=[0, 1, 2, 3, 4]),
    )
    spec = next(t for t in tools.TOOLS if t.name == "create_agent")
    assert spec.needs_approval(data)
    draft = tools.prepare_create(ctx, data)
    assert draft.danger is False
    assert draft.details[1]["value"].startswith("Thứ Hai, thứ Ba")
    assert service.list_agents(db, user.user_id) == []  # chưa duyệt thì chưa có

    agent = tools.execute_create(ctx, draft.input).result["agent"]
    assert agent["status"] == "active"
    assert agent["next_run_at"] == datetime(2026, 12, 22, 0, 30, tzinfo=UTC)
    with pytest.raises(ValidationError):
        tools.execute_create(ctx, draft.input)  # trùng tên


def test_member_cannot_create_vps_agent(db, user):
    member = User(email="em@example.com", name="Em", password_hash=hash_password("matkhau-thu-123"),
                  timezone=TZ, role="member")  # fmt: skip
    db.add(member)
    db.flush()
    ctx = _ctx(db, UserContext(user_id=member.id, timezone=TZ, role="member"))
    data = tools.CreateAgentInput(
        name="Phá", instructions="x", executor="vps", schedule=tools.ScheduleInput(kind="manual")
    )
    with pytest.raises(ValidationError):
        tools.prepare_create(ctx, data)
    with pytest.raises(NotFoundError):  # không thấy agent của người khác
        service.get(db, member.id, _create(db, user)["id"])


def test_vps_run_queues_claude_job_with_approved_instructions(db, user, monkeypatch):
    agent = _create(db, user)
    monkeypatch.setattr(clock, "now", lambda: datetime(2026, 12, 22, 0, 1, tzinfo=UTC))
    assert service.due_agent_ids(db, clock.now()) == [(user.user_id, agent["id"])]

    assert service.start_run(db, user, agent["id"]) is None
    job = db.scalar(select(ClaudeJob))
    assert job.request_text == agent["instructions"]
    assert "agent Trực server" in job.context_note
    a = service.get(db, user.user_id, agent["id"])
    assert (a.last_status, a.last_job_id, a.run_count) == ("running", job.id, 1)
    assert a.next_run_at == datetime(2026, 12, 23, 0, 0, tzinfo=UTC)
    assert job.conversation_id == a.conversation_id
    assert service.start_run(db, user, agent["id"]) is None  # chưa tới giờ: không chạy trùng
    assert db.scalar(select(ClaudeJob.id).where(ClaudeJob.id != job.id)) is None

    claude_job_service.claim(db)
    claude_job_service.finish(db, job.id, {"ok": True, "result": "Đại ca ơi, server ổn."})
    listed = service.list_agents(db, user.user_id)[0]
    assert (listed["last_status"], listed["last_summary"]) == ("done", "Đại ca ơi, server ổn.")


def test_pause_resume_and_run_now(db, user):
    agent = _create(db, user)
    paused = service.set_status(db, user, agent["id"], "paused")
    assert paused["next_run_at"] is None
    assert service.due_agent_ids(db, NOW + timedelta(days=3)) == []
    service.run_now(db, user, agent["id"])  # tạm dừng vẫn chạy tay được một lượt
    assert service.due_agent_ids(db, NOW) == [(user.user_id, agent["id"])]
    service.start_run(db, user, agent["id"])
    assert service.get(db, user.user_id, agent["id"]).next_run_at is None  # vẫn tạm dừng sau lượt tay
    with pytest.raises(ValidationError):
        service.run_now(db, user, agent["id"])  # lượt VPS trước chưa xong
    resumed = service.set_status(db, user, agent["id"], "active")
    assert resumed["next_run_at"] == datetime(2026, 12, 22, 0, 0, tzinfo=UTC)


def test_assistant_agent_runs_chat_turn_in_own_conversation(db, user, monkeypatch):
    from app.ai.models import DbRunRecorder

    fake = FakeClaude()
    monkeypatch.setattr(ai_client, "_client", ai_client.ClaudeClient(sdk=fake, recorder=DbRunRecorder()))
    fake.script.append(text_reply("Giá vàng SJC hôm nay **85,2 triệu**, tăng 0,3 triệu."))
    agent = _create(db, user, name="Tin vàng", executor="tro_ly", instructions="Báo giá vàng SJC.")
    service.run_now(db, user, agent["id"])
    db.commit()

    assert jobs.run_due_agents() == 1

    a = service.get(db, user.user_id, agent["id"])
    db.refresh(a)
    assert a.last_status == "done"
    assert "85,2 triệu" in a.last_summary
    rows = list(db.scalars(select(Message).where(Message.conversation_id == a.conversation_id,
                                                 Message.hidden.is_(False)).order_by(Message.id)))  # fmt: skip
    assert rows[0].text.startswith("[Agent Tin vàng]")
    assert rows[-1].role == "assistant" and rows[-1].notify_done is True


def test_overview_tool_and_delete_card(db, user):
    agent = _create(db, user)
    ctx = _ctx(db, user)
    out = tools.run_list(ctx, tools.ListAgentsInput())
    assert out.result["dang_chay"] == 1
    assert out.actions[0]["screen"] == "agent_list"
    draft = tools.prepare_delete(ctx, tools.AgentIdInput(agent_id=agent["id"]))
    assert draft.danger is True
    tools.execute_delete(ctx, draft.input)
    assert service.list_agents(db, user.user_id) == []


def test_api_list_pause_and_delete(auth_client, db, user):
    agent = _create(db, user)
    db.commit()
    resp = auth_client.get("/api/v1/agents")
    assert resp.status_code == 200, resp.text
    assert resp.json()["data"][0]["schedule_text"] == "Hằng ngày lúc 07:00"
    resp = auth_client.patch(f"/api/v1/agents/{agent['id']}", json={"status": "paused"})
    assert resp.json()["data"]["status"] == "paused"
    assert auth_client.delete(f"/api/v1/agents/{agent['id']}").status_code == 200
    assert auth_client.get("/api/v1/agents").json()["data"] == []
