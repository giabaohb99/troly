"""Kế hoạch (QĐ-75): tiến độ, mốc tự xong, sức khỏe mốc, bản tin sáng, cô lập theo người dùng, công cụ chat."""

from datetime import UTC, date, datetime

import pytest

from app.ai.schemas import ToolContext
from app.core import clock
from app.core.auth import hash_password
from app.core.context import UserContext
from app.core.errors import NotFoundError
from app.core.models import User
from app.modules.plan import service, tools

NOW = datetime(2026, 12, 21, 1, 0, tzinfo=UTC)  # 08:00 giờ Việt Nam, ngày 21/12
TODAY = date(2026, 12, 21)


@pytest.fixture(autouse=True)
def _clock(request, monkeypatch):
    if "auth_client" in request.fixturenames:
        return  # API đi qua đăng nhập thật, giữ giờ thật
    monkeypatch.setattr(clock, "now", lambda: NOW)


def _b1(db, user):
    return service.create_plan(
        db,
        user,
        {
            "title": "Tiếng Anh B1",
            "goal": "Đạt B1 đầu vào thạc sĩ",
            "due_date": date(2027, 6, 30),
            "milestones": [
                {
                    "title": "Ngữ pháp nền",
                    "target_date": date(2026, 12, 20),
                    "items": [{"title": "Thì hiện tại"}],
                },
                {
                    "title": "Nghe đọc",
                    "target_date": date(2026, 12, 23),
                    "items": [
                        {"title": "Đề nghe 1", "due_date": TODAY},
                        {"title": "Đề đọc 1"},
                        {"title": "Đề đọc 2"},
                    ],
                },
                {"title": "Thi thử", "target_date": date(2027, 1, 20)},
            ],
        },
    )


def test_progress_counts_items_and_empty_milestones(db, user):
    p = _b1(db, user)
    assert (p["milestones_total"], p["progress"]) == (3, 0.0)
    assert p["current_milestone"]["title"] == "Ngữ pháp nền"
    assert p["next_item"]["title"] == "Thì hiện tại"
    first = p["milestones"][0]["items"][0]["id"]
    p = service.update_item(db, user, first, {"status": "done"}) and service.get_plan(db, user, p["id"])
    # 5 đơn vị: 1 việc + 3 việc + 1 mốc không việc; xong 1.
    assert p["progress"] == 0.2
    assert p["milestones"][0]["status"] == "done" and p["milestones"][0]["done_at"] == NOW
    assert p["current_milestone"]["title"] == "Nghe đọc"


def test_reopening_item_reopens_done_milestone(db, user):
    p = _b1(db, user)
    item = p["milestones"][0]["items"][0]["id"]
    service.update_item(db, user, item, {"status": "done"})
    service.update_item(db, user, item, {"status": "todo"})
    m = service.get_plan(db, user, p["id"])["milestones"][0]
    assert (m["status"], m["done_at"]) == ("doing", None)


def test_milestone_health(db, user):
    p = _b1(db, user)
    late, risk, ok = p["milestones"]
    assert late["health"] == "tre"  # hạn 20/12, hôm nay 21/12
    assert risk["health"] == "nguy_co" and risk["days_left"] == 2  # còn 2 ngày, xong 0%
    assert ok["health"] == "dung_han"
    for item in risk["items"][:3]:
        service.update_item(db, user, item["id"], {"status": "done"})
    assert service.get_plan(db, user, p["id"])["milestones"][1]["health"] == "xong"
    assert service.get_plan(db, user, p["id"])["late_milestones"] == ["Ngữ pháp nền"]


def test_morning_brief_lists_due_items_and_risky_milestones(db, user):
    _b1(db, user)
    text = service.morning_brief(db, user)
    assert "**Tiếng Anh B1**: xong 0%, đang ở mốc Ngữ pháp nền" in text
    assert "- Mốc trễ: Ngữ pháp nền, hạn 20/12" in text
    assert "- Việc hôm nay: Đề nghe 1" in text
    assert "- Mốc có nguy cơ trễ: Nghe đọc, còn 2 ngày" in text
    assert "Thi thử" not in text  # còn xa, đúng hạn


def test_morning_brief_silent_when_nothing_due(db, user):
    service.create_plan(db, user, {"title": "Đọc sách", "milestones": [{"title": "Xong 3 cuốn"}]})
    assert service.morning_brief(db, user) is None


def test_other_user_cannot_see_or_change_plan(db, user):
    p = _b1(db, user)
    other = User(
        email="nguoi.nha@example.com",
        name="Người nhà",
        password_hash=hash_password("matkhau-thu-456"),
        timezone="Asia/Ho_Chi_Minh",
        role="member",
        must_change_password=False,
    )
    db.add(other)
    db.flush()
    ctx = UserContext(user_id=other.id, timezone=other.timezone)
    assert service.list_plans(db, ctx) == []
    with pytest.raises(NotFoundError):
        service.get_plan(db, ctx, p["id"])
    with pytest.raises(NotFoundError):
        service.update_item(db, ctx, p["milestones"][1]["items"][0]["id"], {"status": "done"})


def test_delete_milestone_removes_its_items(db, user):
    p = _b1(db, user)
    service.delete_milestone(db, user, p["milestones"][1]["id"])
    p = service.get_plan(db, user, p["id"])
    assert [m["title"] for m in p["milestones"]] == ["Ngữ pháp nền", "Thi thử"]
    assert all(len(m["items"]) <= 1 for m in p["milestones"])


def _tool(name):
    return next(t for t in tools.TOOLS if t.name == name)


def _run(db, user, name, **data):
    spec = _tool(name)
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=NOW)
    return spec.run(ctx, spec.input_model.model_validate(data))


def test_tools_create_mark_done_and_report(db, user):
    out = _run(
        db,
        user,
        "create_plan",
        title="Tiếng Anh B1",
        milestones=[
            {
                "title": "Từ vựng",
                "target_date": "2027-01-10",
                "items": [{"title": "Unit 1"}, {"title": "Unit 2"}],
            }
        ],
    )
    plan_id = out.result["plan_id"]
    item_id = out.result["cac_moc"][0]["viec"][0]["item_id"]
    assert out.actions[0]["screen"] == "plan_detail"
    out = _run(db, user, "save_plan_item", item_id=item_id, status="done")
    assert out.result["ke_hoach"]["xong_phan_tram"] == 50
    assert out.result["moc"]["trang_thai"] == "doing"
    out = _run(db, user, "save_milestone", plan_id=plan_id, title="Thi thử", target_date="2027-02-01")
    assert out.result["ke_hoach"]["so_moc_xong"] == "0/2"
    out = _run(db, user, "list_plans")
    assert out.result["items"][0]["viec_tiep_theo"]["title"] == "Unit 2"


def test_api_round_trip(auth_client):
    resp = auth_client.post(
        "/api/v1/plans",
        json={"title": "Tiếng Anh B1", "milestones": [{"title": "Nền", "items": [{"title": "Bài 1"}]}]},
    )
    assert resp.status_code == 201, resp.text
    plan = resp.json()["data"]
    item_id = plan["milestones"][0]["items"][0]["id"]
    resp = auth_client.patch(f"/api/v1/plan-items/{item_id}", json={"status": "done"})
    assert resp.json()["data"]["status"] == "done"
    data = auth_client.get(f"/api/v1/plans/{plan['id']}").json()["data"]
    assert data["progress"] == 1.0 and data["milestones"][0]["status"] == "done"
    assert auth_client.get("/api/v1/plans").json()["data"]["items"][0]["title"] == "Tiếng Anh B1"
