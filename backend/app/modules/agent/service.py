"""Agent con (QĐ-76, docs/20-ai/22-agent-con.md).

Trợ lý chính là đầu mối duy nhất: tạo, sửa, xóa agent qua thẻ duyệt; tạm dừng, chạy ngay không cần duyệt. Nhiệm vụ
của agent chỉ thành lệnh sau khi người dùng bấm Duyệt thẻ, nên nội dung thư, tin, trang web không tự thành agent.

Mỗi lượt chạy (job `run_due_agents`):
- `tro_ly`: một lượt chat của trợ lý trong đoạn chat riêng của agent, dùng đủ công cụ app (thư, lịch, web...).
  Việc cần duyệt (gửi thư, xóa...) vẫn ra thẻ chờ người dùng.
- `vps`: một việc Claude Code trên VPS (QĐ-60, toàn quyền); kết quả báo vào đoạn chat của agent.
"""

import re
import uuid
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.context import UserContext
from app.core.errors import NotFoundError, ValidationError
from app.modules.agent.models import Agent
from app.modules.chat import service as chat_service
from app.modules.claude_job import service as claude_job_service

MAX_AGENTS = 20
MIN_EVERY_HOURS = 1
MAX_EVERY_HOURS = 24 * 7
SUMMARY_MAX = 600
EXECUTOR_TEXT = {"tro_ly": "Trợ lý (công cụ app)", "vps": "Claude trên VPS (toàn quyền)"}
WEEKDAY_TEXT = ["thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy", "Chủ nhật"]
_TIME = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")


# ---------- Lịch ----------


def clean_schedule(
    kind: str, at_time: str | None, weekdays: list[int] | None, every_hours: int | None
) -> dict:
    """Chuẩn hóa lịch: manual (chỉ chạy khi gọi), daily (giờ HH:MM, các thứ; rỗng là mọi ngày), interval (mỗi N giờ)."""
    if kind == "manual":
        return {"schedule_kind": "manual", "at_time": None, "weekdays": [], "every_hours": None}
    if kind == "daily":
        match = _TIME.match((at_time or "").strip())
        if not match:
            raise ValidationError("Giờ chạy phải dạng HH:MM, ví dụ 07:30.")
        days = sorted({int(d) for d in (weekdays or [])})
        if any(d < 0 or d > 6 for d in days):
            raise ValidationError("Thứ trong tuần từ 0 (thứ Hai) tới 6 (Chủ nhật).")
        if len(days) == 7:
            days = []
        at = f"{int(match.group(1)):02d}:{match.group(2)}"
        return {"schedule_kind": "daily", "at_time": at, "weekdays": days, "every_hours": None}
    if kind == "interval":
        hours = int(every_hours or 0)
        if not MIN_EVERY_HOURS <= hours <= MAX_EVERY_HOURS:
            raise ValidationError(f"Chạy lặp từ {MIN_EVERY_HOURS} tới {MAX_EVERY_HOURS} giờ một lần.")
        return {"schedule_kind": "interval", "at_time": None, "weekdays": [], "every_hours": hours}
    raise ValidationError("Lịch chỉ nhận manual, daily hoặc interval.")


def next_run(schedule: dict, after: datetime, tz: str) -> datetime | None:
    """Lần chạy kế tiếp sau `after` (UTC), tính theo giờ của người dùng."""
    kind = schedule["schedule_kind"]
    if kind == "interval":
        return after + timedelta(hours=schedule["every_hours"])
    if kind != "daily":
        return None
    hour, minute = (int(x) for x in schedule["at_time"].split(":"))
    local = clock.to_local(after, tz)
    days = schedule["weekdays"] or list(range(7))
    for offset in range(8):
        day = local.date() + timedelta(days=offset)
        if day.weekday() not in days:
            continue
        at = clock.local_day_start(day, tz).replace(hour=hour, minute=minute)
        if at > local:
            return at.astimezone(after.tzinfo)
    return None  # không tới được: days rỗng đã đổi thành mọi ngày


def describe_schedule(s: dict) -> str:
    if s["schedule_kind"] == "interval":
        return f"Mỗi {s['every_hours']} giờ"
    if s["schedule_kind"] == "daily":
        days = s["weekdays"] or []
        when = "Hằng ngày" if not days else ", ".join(WEEKDAY_TEXT[d] for d in days)
        return f"{when[0].upper()}{when[1:]} lúc {s['at_time']}"
    return "Chỉ chạy khi gọi"


def schedule_text(a: Agent) -> str:
    return describe_schedule(_schedule_of(a))


def _schedule_of(a: Agent) -> dict:
    return {
        "schedule_kind": a.schedule_kind,
        "at_time": a.at_time,
        "weekdays": a.weekdays or [],
        "every_hours": a.every_hours,
    }


# ---------- Đọc ----------


def _refresh_vps_status(session: Session, a: Agent) -> None:
    """Lượt chạy trên VPS xong thì kéo kết quả từ việc Claude về dòng agent."""
    if a.executor != "vps" or a.last_status != "running" or a.last_job_id is None:
        return
    job = claude_job_service.get_job_brief(session, a.user_id, a.last_job_id)
    if job is None:
        a.last_status, a.last_summary = "failed", "Không thấy việc trên VPS."
    elif job["status"] == "done":
        a.last_status, a.last_summary = "done", (job["result"] or "")[:SUMMARY_MAX] or None
    elif job["status"] in ("failed", "cancelled"):
        a.last_status, a.last_summary = "failed", (job["error"] or "Việc bị hủy.")[:SUMMARY_MAX]
    elif job["status"] == "waiting":
        a.last_summary = f"Đang chờ đại ca trả lời: {job['question']}"[:SUMMARY_MAX]


def serialize(a: Agent) -> dict:
    return {
        "id": a.id,
        "name": a.name,
        "instructions": a.instructions,
        "executor": a.executor,
        "executor_text": EXECUTOR_TEXT[a.executor],
        **_schedule_of(a),
        "schedule_text": schedule_text(a),
        "status": a.status,
        "conversation_id": a.conversation_id,
        "next_run_at": a.next_run_at if a.status == "active" else None,
        "last_run_at": a.last_run_at,
        "last_status": a.last_status,
        "last_summary": a.last_summary,
        "run_count": a.run_count,
    }


def list_agents(session: Session, user_id: int) -> list[dict]:
    rows = list(session.scalars(select(Agent).where(Agent.user_id == user_id).order_by(Agent.id)))
    for a in rows:
        _refresh_vps_status(session, a)
    session.flush()
    return [serialize(a) for a in rows]


def get(session: Session, user_id: int, agent_id: int, lock: bool = False) -> Agent:
    stmt = select(Agent).where(Agent.id == agent_id, Agent.user_id == user_id)
    a = session.scalar(stmt.with_for_update() if lock else stmt)
    if a is None:
        raise NotFoundError("Không thấy agent này.")
    return a


def overview(session: Session, user_id: int) -> dict:
    """Tình hình cho trợ lý chính: các agent và việc gần đây đã giao Claude trên VPS."""
    agents = list_agents(session, user_id)
    return {
        "agents": agents,
        "dang_chay": sum(1 for a in agents if a["status"] == "active"),
        "tam_dung": sum(1 for a in agents if a["status"] == "paused"),
        "viec_claude_gan_day": claude_job_service.list_jobs(session, user_id, limit=5),
    }


# ---------- Ghi ----------


def validate_text(name: str, instructions: str) -> tuple[str, str]:
    name = " ".join((name or "").split())[:80]
    instructions = (instructions or "").strip()
    if not name:
        raise ValidationError("Đặt tên cho agent.")
    if not instructions:
        raise ValidationError("Agent cần nhiệm vụ.")
    if len(instructions) > 4000:
        raise ValidationError("Nhiệm vụ dài quá 4000 ký tự.")
    return name, instructions


def check_executor(user: UserContext, executor: str) -> None:
    if executor not in EXECUTOR_TEXT:
        raise ValidationError("Nơi chạy chỉ nhận tro_ly hoặc vps.")
    if executor == "vps" and not user.is_owner:
        raise ValidationError("Chỉ chủ tài khoản được tạo agent chạy trên VPS.")


def _name_taken(session: Session, user_id: int, name: str, except_id: int | None = None) -> bool:
    stmt = select(Agent.id).where(Agent.user_id == user_id, func.lower(Agent.name) == name.lower())
    if except_id is not None:
        stmt = stmt.where(Agent.id != except_id)
    return session.scalar(stmt.limit(1)) is not None


def create_agent(session: Session, user: UserContext, data: dict) -> dict:
    """Tạo agent đã duyệt. `data`: name, instructions, executor, schedule (kind, at_time, weekdays, every_hours)."""
    name, instructions = validate_text(data.get("name"), data.get("instructions"))
    check_executor(user, data.get("executor"))
    sched = data.get("schedule") or {}
    schedule = clean_schedule(sched.get("kind", "manual"), sched.get("at_time"), sched.get("weekdays"),
                              sched.get("every_hours"))  # fmt: skip
    count = session.scalar(select(func.count()).select_from(Agent).where(Agent.user_id == user.user_id))
    if count >= MAX_AGENTS:
        raise ValidationError(f"Tối đa {MAX_AGENTS} agent; xóa bớt agent không dùng.")
    if _name_taken(session, user.user_id, name):
        raise ValidationError(f"Đã có agent tên {name}.")
    a = Agent(
        user_id=user.user_id,
        name=name,
        instructions=instructions,
        executor=data["executor"],
        **schedule,
        status="active",
        next_run_at=next_run(schedule, clock.now(), user.timezone),
    )
    session.add(a)
    session.flush()
    return serialize(a)


def update_agent(session: Session, user: UserContext, agent_id: int, changes: dict) -> dict:
    """Sửa tên, nhiệm vụ, nơi chạy, lịch (chỉ trường có trong `changes`). Đổi lịch thì tính lại lần chạy kế."""
    a = get(session, user.user_id, agent_id, lock=True)
    name, instructions = validate_text(
        changes.get("name") or a.name, changes.get("instructions") or a.instructions
    )
    if name.lower() != a.name.lower() and _name_taken(session, user.user_id, name, a.id):
        raise ValidationError(f"Đã có agent tên {name}.")
    if changes.get("executor"):
        check_executor(user, changes["executor"])
        a.executor = changes["executor"]
    a.name, a.instructions = name, instructions
    if changes.get("schedule"):
        sched = changes["schedule"]
        schedule = clean_schedule(sched.get("kind", a.schedule_kind), sched.get("at_time"), sched.get("weekdays"),
                                  sched.get("every_hours"))  # fmt: skip
        for key, value in schedule.items():
            setattr(a, key, value)
        a.next_run_at = next_run(schedule, clock.now(), user.timezone)
    session.flush()
    return serialize(a)


def delete_agent(session: Session, user: UserContext, agent_id: int) -> dict:
    """Xóa agent; đoạn chat báo cáo của nó vẫn giữ để đọc lại."""
    a = get(session, user.user_id, agent_id, lock=True)
    name = a.name
    session.delete(a)
    session.flush()
    return {"id": agent_id, "name": name, "deleted": True}


def set_status(session: Session, user: UserContext, agent_id: int, status: str) -> dict:
    if status not in ("active", "paused"):
        raise ValidationError("Trạng thái chỉ nhận active hoặc paused.")
    a = get(session, user.user_id, agent_id, lock=True)
    if status != a.status:
        a.status = status
        a.next_run_at = next_run(_schedule_of(a), clock.now(), user.timezone) if status == "active" else None
    session.flush()
    return serialize(a)


def run_now(session: Session, user: UserContext, agent_id: int) -> dict:
    """Xếp chạy ngay ở vòng worker kế tiếp (tối đa khoảng một phút), kể cả agent đang tạm dừng hoặc chỉ chạy khi gọi."""
    a = get(session, user.user_id, agent_id, lock=True)
    if a.last_status == "running" and a.executor == "vps":
        _refresh_vps_status(session, a)
        if a.last_status == "running":
            raise ValidationError("Lượt trước trên VPS chưa xong.")
    a.next_run_at = clock.now()
    session.flush()
    return serialize(a)


# ---------- Chạy (worker) ----------


def due_agent_ids(session: Session, now: datetime) -> list[tuple[int, int]]:
    """(user_id, agent_id) tới giờ chạy. Agent tạm dừng chỉ chạy khi người dùng bấm chạy ngay (next_run_at đặt tay)."""
    rows = session.execute(
        select(Agent.user_id, Agent.id).where(Agent.next_run_at.is_not(None), Agent.next_run_at <= now)
        .order_by(Agent.next_run_at)
    ).all()  # fmt: skip
    return [(r.user_id, r.id) for r in rows]


def _conversation(session: Session, user: UserContext, a: Agent) -> int:
    conversation_id = chat_service.open_report_conversation(
        session, user.user_id, user.timezone, f"Agent: {a.name}", a.conversation_id
    )
    a.conversation_id = conversation_id
    return conversation_id


def start_run(session: Session, user: UserContext, agent_id: int) -> dict | None:
    """Bước một của lượt chạy, trong giao dịch của worker: dời lịch, mở đoạn chat, giao việc VPS nếu là agent VPS.
    Trả việc cần làm tiếp cho agent trợ lý (lượt chat chạy ngoài giao dịch này), hoặc None."""
    a = get(session, user.user_id, agent_id, lock=True)
    now = clock.now()
    if a.next_run_at is None or a.next_run_at > now:
        return None  # vòng khác đã chạy
    a.next_run_at = next_run(_schedule_of(a), now, user.timezone) if a.status == "active" else None
    a.last_run_at, a.run_count = now, (a.run_count or 0) + 1
    conversation_id = _conversation(session, user, a)
    if a.executor == "vps":
        _refresh_vps_status(session, a)
        if a.last_status == "running":
            a.last_summary = "Bỏ một lượt vì lượt trước trên VPS chưa xong."
            session.flush()
            return None
        note = (
            f"Đây là lượt chạy định kỳ số {a.run_count} của agent {a.name} ({schedule_text(a)}). "
            f"Kết quả lượt trước: {a.last_summary or 'chưa có'}"
        )
        job = claude_job_service.create_agent_job(
            session, user.user_id, conversation_id, a.instructions, note
        )
        a.last_status, a.last_job_id, a.last_summary = "running", job["id"], None
        session.flush()
        return None
    a.last_status, a.last_summary = "running", None
    session.flush()
    return {
        "agent_id": a.id,
        "conversation_id": conversation_id,
        "text": f"[Agent {a.name}]\n{a.instructions}",
    }


def run_assistant_turn(session: Session, user: UserContext, task: dict) -> tuple[str, str | None]:
    """Chạy một lượt trợ lý cho agent `tro_ly`; trả (trạng thái, tóm tắt). Tin trả lời bật thông báo."""
    prepared = chat_service.prepare_turn(
        session, user, task["text"], None, uuid.uuid4(), [], task["conversation_id"]
    )
    try:
        result = chat_service.run_turn_json(prepared)
    except Exception as exc:  # lỗi AI đã ghi ở chat; agent chỉ cần biết lượt hỏng
        return "failed", str(getattr(exc, "message", "") or "Trợ lý lỗi khi chạy agent.")[:SUMMARY_MAX]
    answer = result.get("assistant_message") or {}
    if answer.get("id"):
        chat_service.mark_notify_done(user.user_id, answer["id"])
    return "done", (answer.get("text") or "")[:SUMMARY_MAX] or None


def finish_run(session: Session, user_id: int, agent_id: int, status: str, summary: str | None) -> None:
    a = session.scalar(select(Agent).where(Agent.id == agent_id, Agent.user_id == user_id).with_for_update())
    if a is not None:
        a.last_status, a.last_summary = status, summary
        session.flush()
