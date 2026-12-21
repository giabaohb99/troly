"""Kế hoạch (QĐ-75, 21-ke-hoach.md). Hàm công khai dùng chung cho API, công cụ AI và job bản tin sáng.

Tiến độ: mỗi việc là một đơn vị, mốc chưa có việc thì chính mốc là một đơn vị; mốc đã xong thì mọi đơn vị
của nó tính là xong. Mốc tự xong khi mọi việc xong, tự về `doing` khi có việc mở lại.
"""

from datetime import date, datetime

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.context import UserContext
from app.core.errors import NotFoundError, ValidationError
from app.modules.plan.models import Plan, PlanItem, PlanMilestone

PLAN_STATUSES = ("active", "paused", "done", "archived")
STEP_STATUSES = ("todo", "doing", "done")
RISK_DAYS = 3  # còn từ ngần này ngày trở xuống mà mốc chưa xong quá RISK_PROGRESS thì là có nguy cơ trễ
RISK_PROGRESS = 0.7
SOON_DAYS = 7  # bản tin sáng nhắc mốc tới hạn trong ngần này ngày
MAX_STEPS = 60  # số mốc tối đa mỗi kế hoạch, số việc tối đa mỗi mốc


def today_for(user: UserContext) -> date:
    return clock.to_local(clock.now(), user.timezone).date()


# ---------- đọc ----------


def _plan(session: Session, user_id: int, plan_id: int) -> Plan:
    p = session.scalar(select(Plan).where(Plan.id == plan_id, Plan.user_id == user_id))
    if p is None:
        raise NotFoundError("Không tìm thấy kế hoạch.")
    return p


def _milestone(session: Session, user_id: int, milestone_id: int) -> PlanMilestone:
    m = session.scalar(
        select(PlanMilestone).where(PlanMilestone.id == milestone_id, PlanMilestone.user_id == user_id)
    )
    if m is None:
        raise NotFoundError("Không tìm thấy mốc.")
    return m


def _item(session: Session, user_id: int, item_id: int) -> PlanItem:
    i = session.scalar(select(PlanItem).where(PlanItem.id == item_id, PlanItem.user_id == user_id))
    if i is None:
        raise NotFoundError("Không tìm thấy việc của kế hoạch.")
    return i


def _children(session: Session, plan_id: int) -> tuple[list[PlanMilestone], dict[int, list[PlanItem]]]:
    milestones = list(
        session.scalars(
            select(PlanMilestone)
            .where(PlanMilestone.plan_id == plan_id)
            .order_by(PlanMilestone.position, PlanMilestone.id)
        )
    )
    items: dict[int, list[PlanItem]] = {m.id: [] for m in milestones}
    for i in session.scalars(
        select(PlanItem).where(PlanItem.plan_id == plan_id).order_by(PlanItem.position, PlanItem.id)
    ):
        items.setdefault(i.milestone_id, []).append(i)
    return milestones, items


def _units(m: PlanMilestone, items: list[PlanItem]) -> tuple[int, int]:
    """(xong, tổng) đơn vị của một mốc."""
    if not items:
        return (1 if m.status == "done" else 0), 1
    if m.status == "done":
        return len(items), len(items)
    return sum(1 for i in items if i.status == "done"), len(items)


def milestone_health(m: PlanMilestone, items: list[PlanItem], today: date) -> str | None:
    """`xong`, `tre`, `nguy_co`, `dung_han`; mốc chưa xong mà không có ngày đích thì None."""
    if m.status == "done":
        return "xong"
    if m.target_date is None:
        return None
    if m.target_date < today:
        return "tre"
    done, total = _units(m, items)
    if (m.target_date - today).days <= RISK_DAYS and done / total < RISK_PROGRESS:
        return "nguy_co"
    return "dung_han"


def _item_dict(i: PlanItem) -> dict:
    return {
        "id": i.id,
        "milestone_id": i.milestone_id,
        "title": i.title,
        "note": i.note,
        "url": i.url,
        "due_date": i.due_date,
        "status": i.status,
        "position": i.position,
        "done_at": i.done_at,
    }


def _milestone_dict(m: PlanMilestone, items: list[PlanItem], today: date) -> dict:
    done, total = _units(m, items)
    return {
        "id": m.id,
        "plan_id": m.plan_id,
        "title": m.title,
        "note": m.note,
        "target_date": m.target_date,
        "status": m.status,
        "position": m.position,
        "done_at": m.done_at,
        "progress": round(done / total, 3),
        "health": milestone_health(m, items, today),
        "days_left": (m.target_date - today).days if m.target_date and m.status != "done" else None,
        "items": [_item_dict(i) for i in items],
    }


def _plan_dict(
    p: Plan, milestones: list[PlanMilestone], items: dict[int, list[PlanItem]], today: date
) -> dict:
    ms = [_milestone_dict(m, items.get(m.id, []), today) for m in milestones]
    done = total = 0
    for m in milestones:
        d, t = _units(m, items.get(m.id, []))
        done, total = done + d, total + t
    current = next((m for m in ms if m["status"] != "done"), None)
    next_item = None
    if current:
        next_item = next((i for i in current["items"] if i["status"] != "done"), None)
    return {
        "id": p.id,
        "title": p.title,
        "goal": p.goal,
        "due_date": p.due_date,
        "status": p.status,
        "created_at": p.created_at,
        "updated_at": p.updated_at,
        "progress": round(done / total, 3) if total else 0.0,
        "milestones_done": sum(1 for m in ms if m["status"] == "done"),
        "milestones_total": len(ms),
        "current_milestone": {
            k: current[k] for k in ("id", "title", "target_date", "health", "days_left", "progress")
        }
        if current
        else None,
        "next_item": {k: next_item[k] for k in ("id", "title", "due_date", "url")} if next_item else None,
        "late_milestones": [m["title"] for m in ms if m["health"] == "tre"],
        "milestones": ms,
    }


def get_plan(session: Session, user: UserContext, plan_id: int) -> dict:
    p = _plan(session, user.user_id, plan_id)
    milestones, items = _children(session, p.id)
    return _plan_dict(p, milestones, items, today_for(user))


def list_plans(session: Session, user: UserContext, include_closed: bool = False) -> list[dict]:
    """Kế hoạch kèm tiến độ (không kèm danh sách mốc), đang chạy trước, mới sửa trước."""
    stmt = select(Plan).where(Plan.user_id == user.user_id)
    if not include_closed:
        stmt = stmt.where(Plan.status.in_(("active", "paused")))
    order = case({status: pos for pos, status in enumerate(PLAN_STATUSES)}, value=Plan.status)
    plans = session.scalars(stmt.order_by(order, Plan.updated_at.desc(), Plan.id.desc())).all()
    today = today_for(user)
    out = []
    for p in plans:
        milestones, items = _children(session, p.id)
        d = _plan_dict(p, milestones, items, today)
        d.pop("milestones")
        out.append(d)
    return out


def milestone_plan_id(session: Session, user: UserContext, milestone_id: int) -> int:
    return _milestone(session, user.user_id, milestone_id).plan_id


def item_plan_id(session: Session, user: UserContext, item_id: int) -> int:
    return _item(session, user.user_id, item_id).plan_id


# ---------- ghi ----------


def _check_status(value: str | None, allowed: tuple[str, ...]) -> None:
    if value is not None and value not in allowed:
        raise ValidationError(fields={"status": "Trạng thái không hợp lệ."})


def _title(value: str | None, limit: int) -> str:
    title = " ".join((value or "").split())
    if not title:
        raise ValidationError(fields={"title": "Nhập tên."})
    if len(title) > limit:
        raise ValidationError(fields={"title": f"Tên tối đa {limit} ký tự."})
    return title


def _touch(session: Session, user_id: int, plan_id: int) -> None:
    _plan(session, user_id, plan_id).updated_at = clock.now()


def _next_position(session: Session, model, parent_col, parent_id: int) -> int:
    count = session.scalar(select(func.count()).select_from(model).where(parent_col == parent_id)) or 0
    if count >= MAX_STEPS:
        raise ValidationError(f"Tối đa {MAX_STEPS} mục ở mỗi cấp.")
    current = session.scalar(select(func.max(model.position)).where(parent_col == parent_id))
    return 0 if current is None else current + 1


def _set_step_status(step, status: str, now: datetime) -> None:
    step.status = status
    step.done_at = now if status == "done" else None


def _sync_milestone(session: Session, m: PlanMilestone, now: datetime) -> None:
    """Mọi việc xong thì mốc xong; có việc chưa xong mà mốc đang xong thì mốc về `doing`."""
    items = list(session.scalars(select(PlanItem).where(PlanItem.milestone_id == m.id)))
    if not items:
        return
    if all(i.status == "done" for i in items):
        if m.status != "done":
            _set_step_status(m, "done", now)
    elif m.status == "done" or (m.status == "todo" and any(i.status != "todo" for i in items)):
        _set_step_status(m, "doing", now)


def create_plan(session: Session, user: UserContext, data: dict) -> dict:
    """`data`: title, goal, due_date, milestones [{title, note, target_date, items [{title, note, url, due_date}]}]."""
    p = Plan(
        user_id=user.user_id,
        title=_title(data.get("title"), 200),
        goal=data.get("goal"),
        due_date=data.get("due_date"),
    )
    session.add(p)
    session.flush()
    milestones = data.get("milestones") or []
    if len(milestones) > MAX_STEPS:
        raise ValidationError(f"Tối đa {MAX_STEPS} mốc mỗi kế hoạch.")
    for pos, m in enumerate(milestones):
        _add_milestone(session, user, p, m, pos)
    session.flush()
    return get_plan(session, user, p.id)


def update_plan(session: Session, user: UserContext, plan_id: int, changes: dict) -> dict:
    p = _plan(session, user.user_id, plan_id)
    _check_status(changes.get("status"), PLAN_STATUSES)
    if "title" in changes:
        p.title = _title(changes["title"], 200)
    for key in ("goal", "due_date", "status"):
        if key in changes:
            setattr(p, key, changes[key])
    p.updated_at = clock.now()
    session.flush()
    return get_plan(session, user, p.id)


def delete_plan(session: Session, user: UserContext, plan_id: int) -> None:
    session.delete(_plan(session, user.user_id, plan_id))
    session.flush()


def _add_milestone(session: Session, user: UserContext, p: Plan, data: dict, position: int) -> PlanMilestone:
    m = PlanMilestone(
        user_id=user.user_id,
        plan_id=p.id,
        title=_title(data.get("title"), 300),
        note=data.get("note"),
        target_date=data.get("target_date"),
        position=position,
    )
    session.add(m)
    session.flush()
    items = data.get("items") or []
    if len(items) > MAX_STEPS:
        raise ValidationError(f"Tối đa {MAX_STEPS} việc mỗi mốc.")
    for pos, i in enumerate(items):
        session.add(_new_item(user, m, i, pos))
    return m


def _new_item(user: UserContext, m: PlanMilestone, data: dict, position: int) -> PlanItem:
    return PlanItem(
        user_id=user.user_id,
        plan_id=m.plan_id,
        milestone_id=m.id,
        title=_title(data.get("title"), 500),
        note=data.get("note"),
        url=data.get("url"),
        due_date=data.get("due_date"),
        position=position,
    )


def add_milestone(session: Session, user: UserContext, plan_id: int, data: dict) -> dict:
    p = _plan(session, user.user_id, plan_id)
    m = _add_milestone(
        session, user, p, data, _next_position(session, PlanMilestone, PlanMilestone.plan_id, p.id)
    )
    p.updated_at = clock.now()
    session.flush()
    milestones, items = _children(session, p.id)
    return _milestone_dict(m, items.get(m.id, []), today_for(user))


def update_milestone(session: Session, user: UserContext, milestone_id: int, changes: dict) -> dict:
    m = _milestone(session, user.user_id, milestone_id)
    _check_status(changes.get("status"), STEP_STATUSES)
    now = clock.now()
    if "title" in changes:
        m.title = _title(changes["title"], 300)
    for key in ("note", "target_date", "position"):
        if key in changes:
            setattr(m, key, changes[key])
    if changes.get("status") and changes["status"] != m.status:
        _set_step_status(m, changes["status"], now)
    _touch(session, user.user_id, m.plan_id)
    session.flush()
    items = list(
        session.scalars(select(PlanItem).where(PlanItem.milestone_id == m.id).order_by(PlanItem.position))
    )
    return _milestone_dict(m, items, today_for(user))


def delete_milestone(session: Session, user: UserContext, milestone_id: int) -> None:
    m = _milestone(session, user.user_id, milestone_id)
    _touch(session, user.user_id, m.plan_id)
    session.delete(m)
    session.flush()


def add_item(session: Session, user: UserContext, milestone_id: int, data: dict) -> dict:
    m = _milestone(session, user.user_id, milestone_id)
    i = _new_item(user, m, data, _next_position(session, PlanItem, PlanItem.milestone_id, m.id))
    session.add(i)
    session.flush()
    _sync_milestone(session, m, clock.now())
    _touch(session, user.user_id, m.plan_id)
    session.flush()
    return _item_dict(i)


def update_item(session: Session, user: UserContext, item_id: int, changes: dict) -> dict:
    i = _item(session, user.user_id, item_id)
    _check_status(changes.get("status"), STEP_STATUSES)
    now = clock.now()
    if "title" in changes:
        i.title = _title(changes["title"], 500)
    for key in ("note", "url", "due_date", "position"):
        if key in changes:
            setattr(i, key, changes[key])
    if "milestone_id" in changes and changes["milestone_id"] != i.milestone_id:
        target = _milestone(session, user.user_id, changes["milestone_id"])
        if target.plan_id != i.plan_id:
            raise ValidationError("Chỉ chuyển việc sang mốc của cùng kế hoạch.")
        old = _milestone(session, user.user_id, i.milestone_id)
        i.milestone_id = target.id
        session.flush()
        _sync_milestone(session, old, now)
    if changes.get("status") and changes["status"] != i.status:
        _set_step_status(i, changes["status"], now)
    session.flush()
    _sync_milestone(session, _milestone(session, user.user_id, i.milestone_id), now)
    _touch(session, user.user_id, i.plan_id)
    session.flush()
    return _item_dict(i)


def delete_item(session: Session, user: UserContext, item_id: int) -> None:
    i = _item(session, user.user_id, item_id)
    m = _milestone(session, user.user_id, i.milestone_id)
    session.delete(i)
    session.flush()
    _sync_milestone(session, m, clock.now())
    _touch(session, user.user_id, m.plan_id)
    session.flush()


# ---------- bản tin sáng ----------


def users_with_active_plans(session: Session) -> list[int]:
    return list(session.scalars(select(Plan.user_id).where(Plan.status == "active").distinct()))


def _d(value: date) -> str:
    return value.strftime("%d/%m")


def morning_brief(session: Session, user: UserContext) -> str | None:
    """Bản tin sáng không dùng AI: việc tới hạn hôm nay và quá hạn, mốc trễ, có nguy cơ trễ, mốc tới hạn trong
    SOON_DAYS ngày, việc tiếp theo của mỗi kế hoạch. Không có gì đáng báo thì None."""
    today = today_for(user)
    lines: list[str] = []
    for plan in list_plans(session, user):
        if plan["status"] != "active":
            continue
        detail = get_plan(session, user, plan["id"])
        part: list[str] = []
        for m in detail["milestones"]:
            if m["status"] == "done":
                continue
            for i in m["items"]:
                if i["status"] != "done" and i["due_date"] and i["due_date"] <= today:
                    late = "" if i["due_date"] == today else f" (quá hạn từ {_d(i['due_date'])})"
                    part.append(f"- Việc hôm nay: {i['title']}{late}")
            if m["health"] == "tre":
                part.append(
                    f"- Mốc trễ: {m['title']}, hạn {_d(m['target_date'])}, xong {round(m['progress'] * 100)}%"
                )
            elif m["health"] == "nguy_co":
                part.append(
                    f"- Mốc có nguy cơ trễ: {m['title']}, còn {m['days_left']} ngày, "
                    f"xong {round(m['progress'] * 100)}%"
                )
            elif m["days_left"] is not None and m["days_left"] <= SOON_DAYS:
                part.append(
                    f"- Mốc sắp tới: {m['title']}, hạn {_d(m['target_date'])} (còn {m['days_left']} ngày)"
                )
        if not part:
            continue
        head = f"**{detail['title']}**: xong {round(detail['progress'] * 100)}%"
        if detail["current_milestone"]:
            head += f", đang ở mốc {detail['current_milestone']['title']}"
        lines.append(head)
        lines.extend(part)
        if detail["next_item"]:
            lines.append(f"- Việc tiếp theo: {detail['next_item']['title']}")
        lines.append("")
    if not lines:
        return None
    return "Bản tin kế hoạch sáng nay:\n\n" + "\n".join(lines).strip()
