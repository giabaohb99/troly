"""Công cụ AI của Kế hoạch (QĐ-75, 21-ke-hoach.md): xem, lập, sửa kế hoạch, mốc, việc của mốc.

Kết quả có sẵn phần trăm, mốc hiện tại, sức khỏe mốc (`xong`, `tre`, `nguy_co`, `dung_han`), việc tiếp theo,
để trợ lý báo tiến độ đủ ý mà không phải tự tính.
"""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.ai import actions as act
from app.ai.schemas import AiError, ToolContext, ToolOutput, ToolSpec
from app.modules.plan import service

SCREEN_LIST = "plan_list"
SCREEN_DETAIL = "plan_detail"


def _open(plan_id: int) -> list[dict]:
    return [act.open_screen("Mở kế hoạch", SCREEN_DETAIL, {"plan_id": plan_id})]


def _pct(value: float) -> int:
    return round(value * 100)


def _brief_plan(p: dict) -> dict:
    out = {
        "plan_id": p["id"],
        "ten": p["title"],
        "muc_tieu": p["goal"],
        "han": p["due_date"],
        "trang_thai": p["status"],
        "xong_phan_tram": _pct(p["progress"]),
        "so_moc_xong": f"{p['milestones_done']}/{p['milestones_total']}",
        "moc_hien_tai": p["current_milestone"],
        "viec_tiep_theo": p["next_item"],
        "moc_tre": p["late_milestones"],
    }
    if out["moc_hien_tai"]:
        out["moc_hien_tai"] = {**out["moc_hien_tai"], "progress": _pct(out["moc_hien_tai"]["progress"])}
    return out


def _brief_milestone(m: dict) -> dict:
    return {
        "milestone_id": m["id"],
        "ten": m["title"],
        "ngay_dich": m["target_date"],
        "trang_thai": m["status"],
        "suc_khoe": m["health"],
        "con_ngay": m["days_left"],
        "xong_phan_tram": _pct(m["progress"]),
        "ghi_chu": m["note"],
        "viec": [
            {
                "item_id": i["id"],
                "ten": i["title"],
                "trang_thai": i["status"],
                "han": i["due_date"],
                "link": i["url"],
            }
            for i in m["items"]
        ],
    }


class ItemDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str
    due_date: date | None = Field(default=None, description="Hạn của việc; null nếu không có")
    url: str | None = Field(default=None, description="Link tài liệu, đề ôn (chỉ nguồn chính thức, miễn phí)")
    note: str | None = None


class MilestoneDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str
    target_date: date | None = Field(default=None, description="Ngày đích của mốc")
    note: str | None = None
    items: list[ItemDraft] = Field(default_factory=list, description="Việc cần làm để đạt mốc")


class ListPlansInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    include_closed: bool | None = Field(default=None, description="true để xem cả kế hoạch đã xong, đã cất")


class ViewPlanInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_id: int


class CreatePlanInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str
    goal: str | None = Field(default=None, description="Mục tiêu cuối, đo được nếu có")
    due_date: date | None = Field(default=None, description="Hạn cả kế hoạch")
    milestones: list[MilestoneDraft] = Field(default_factory=list, description="Các mốc theo thứ tự")


class UpdatePlanInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_id: int
    title: str | None = None
    goal: str | None = None
    due_date: date | None = None
    status: Literal["active", "paused", "done", "archived"] | None = Field(
        default=None, description="paused: tạm dừng; done: xong; archived: cất đi"
    )


class SaveMilestoneInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_id: int | None = Field(
        default=None, description="Thêm mốc mới vào kế hoạch này (bỏ trống milestone_id)"
    )
    milestone_id: int | None = Field(default=None, description="Sửa mốc có sẵn")
    title: str | None = None
    target_date: date | None = None
    note: str | None = None
    status: Literal["todo", "doing", "done"] | None = None
    items: list[ItemDraft] = Field(default_factory=list, description="Chỉ khi thêm mốc mới: việc của mốc")


class SavePlanItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    milestone_id: int | None = Field(default=None, description="Thêm việc mới vào mốc này (bỏ trống item_id)")
    item_id: int | None = Field(default=None, description="Sửa việc có sẵn")
    title: str | None = None
    due_date: date | None = None
    url: str | None = None
    note: str | None = None
    status: Literal["todo", "doing", "done"] | None = Field(default=None, description="done: đánh dấu xong")
    move_to_milestone_id: int | None = Field(
        default=None, description="Chuyển việc sang mốc khác cùng kế hoạch"
    )


class RemovePlanEntryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["milestone", "item"]
    entry_id: int


def run_list_plans(ctx: ToolContext, data: ListPlansInput) -> ToolOutput:
    plans = service.list_plans(ctx.session, ctx.user, include_closed=bool(data.include_closed))
    return ToolOutput(
        result={"items": [_brief_plan(p) for p in plans], "hom_nay": service.today_for(ctx.user)},
        actions=[act.open_screen("Mở Kế hoạch", SCREEN_LIST)],
    )


def run_view_plan(ctx: ToolContext, data: ViewPlanInput) -> ToolOutput:
    p = service.get_plan(ctx.session, ctx.user, data.plan_id)
    return ToolOutput(
        result={
            **_brief_plan(p),
            "hom_nay": service.today_for(ctx.user),
            "cac_moc": [_brief_milestone(m) for m in p["milestones"]],
        },
        actions=_open(p["id"]),
    )


def run_create_plan(ctx: ToolContext, data: CreatePlanInput) -> ToolOutput:
    p = service.create_plan(ctx.session, ctx.user, data.model_dump())
    return ToolOutput(
        result={**_brief_plan(p), "cac_moc": [_brief_milestone(m) for m in p["milestones"]]},
        actions=_open(p["id"]),
    )


def run_update_plan(ctx: ToolContext, data: UpdatePlanInput) -> ToolOutput:
    changes = data.model_dump(exclude={"plan_id"}, exclude_none=True)
    if not changes:
        raise AiError("VALIDATION_ERROR", "Không có gì để sửa.")
    p = service.update_plan(ctx.session, ctx.user, data.plan_id, changes)
    return ToolOutput(result=_brief_plan(p), actions=_open(p["id"]))


def run_save_milestone(ctx: ToolContext, data: SaveMilestoneInput) -> ToolOutput:
    if data.milestone_id is None:
        if data.plan_id is None or not data.title:
            raise AiError("VALIDATION_ERROR", "Thêm mốc cần plan_id và title; sửa mốc cần milestone_id.")
        m = service.add_milestone(ctx.session, ctx.user, data.plan_id, data.model_dump(exclude={"plan_id"}))
    else:
        changes = data.model_dump(include={"title", "target_date", "note", "status"}, exclude_none=True)
        if not changes:
            raise AiError("VALIDATION_ERROR", "Không có gì để sửa.")
        m = service.update_milestone(ctx.session, ctx.user, data.milestone_id, changes)
    plan = service.get_plan(ctx.session, ctx.user, m["plan_id"])
    return ToolOutput(
        result={"moc": _brief_milestone(m), "ke_hoach": _brief_plan(plan)},
        actions=_open(m["plan_id"]),
    )


def run_save_plan_item(ctx: ToolContext, data: SavePlanItemInput) -> ToolOutput:
    if data.item_id is None:
        if data.milestone_id is None or not data.title:
            raise AiError("VALIDATION_ERROR", "Thêm việc cần milestone_id và title; sửa việc cần item_id.")
        item = service.add_item(
            ctx.session,
            ctx.user,
            data.milestone_id,
            data.model_dump(include={"title", "due_date", "url", "note"}),
        )
        if data.status and data.status != "todo":
            item = service.update_item(ctx.session, ctx.user, item["id"], {"status": data.status})
    else:
        changes = data.model_dump(include={"title", "due_date", "url", "note", "status"}, exclude_none=True)
        if data.move_to_milestone_id is not None:
            changes["milestone_id"] = data.move_to_milestone_id
        if not changes:
            raise AiError("VALIDATION_ERROR", "Không có gì để sửa.")
        item = service.update_item(ctx.session, ctx.user, data.item_id, changes)
    plan = service.get_plan(ctx.session, ctx.user, _plan_of_milestone(ctx, item["milestone_id"]))
    milestone = next(m for m in plan["milestones"] if m["id"] == item["milestone_id"])
    return ToolOutput(
        result={"viec": item, "moc": _brief_milestone(milestone), "ke_hoach": _brief_plan(plan)},
        actions=_open(plan["id"]),
    )


def _plan_of_milestone(ctx: ToolContext, milestone_id: int) -> int:
    return service.milestone_plan_id(ctx.session, ctx.user, milestone_id)


def run_remove_plan_entry(ctx: ToolContext, data: RemovePlanEntryInput) -> ToolOutput:
    if data.kind == "milestone":
        plan_id = service.milestone_plan_id(ctx.session, ctx.user, data.entry_id)
        service.delete_milestone(ctx.session, ctx.user, data.entry_id)
    else:
        plan_id = service.item_plan_id(ctx.session, ctx.user, data.entry_id)
        service.delete_item(ctx.session, ctx.user, data.entry_id)
    plan = service.get_plan(ctx.session, ctx.user, plan_id)
    return ToolOutput(
        result={"da_xoa": {data.kind: data.entry_id}, "ke_hoach": _brief_plan(plan)}, actions=_open(plan_id)
    )


TOOLS = [
    ToolSpec(
        name="list_plans",
        label="Đang xem kế hoạch",
        description=(
            "Liệt kê kế hoạch dài hạn (học, dự án cá nhân) kèm phần trăm xong, mốc hiện tại, mốc trễ, việc tiếp "
            "theo. Dùng khi hỏi tiến độ chung hoặc cần plan_id."
        ),
        input_model=ListPlansInput,
        run=run_list_plans,
    ),
    ToolSpec(
        name="view_plan",
        label="Đang xem kế hoạch",
        description=(
            "Xem chi tiết một kế hoạch: từng mốc (ngày đích, sức khỏe xong/tre/nguy_co/dung_han, phần trăm) và "
            "việc của mốc. Báo tiến độ đủ ý: đang ở mốc nào, đúng hạn hay trễ bao nhiêu ngày, đã xong gì, việc "
            "tiếp theo."
        ),
        input_model=ViewPlanInput,
        run=run_view_plan,
    ),
    ToolSpec(
        name="create_plan",
        label="Đang lập kế hoạch",
        description=(
            "Lập kế hoạch mới cùng các mốc và việc trong một lần gọi. Hỏi lại khi chưa rõ mục tiêu hoặc hạn; "
            "ngày đích các mốc chia đều tới hạn, việc cụ thể làm được. Việc của kế hoạch không vào Google Tasks."
        ),
        input_model=CreatePlanInput,
        run=run_create_plan,
    ),
    ToolSpec(
        name="update_plan",
        label="Đang sửa kế hoạch",
        description="Sửa tên, mục tiêu, hạn của kế hoạch; tạm dừng, đánh dấu xong hoặc cất kế hoạch.",
        input_model=UpdatePlanInput,
        run=run_update_plan,
    ),
    ToolSpec(
        name="save_milestone",
        label="Đang sửa mốc",
        description=(
            "Thêm mốc mới (plan_id, title, có thể kèm items) hoặc sửa mốc (milestone_id): đổi tên, dời ngày "
            "đích, đánh dấu xong. Mốc tự xong khi mọi việc của nó xong."
        ),
        input_model=SaveMilestoneInput,
        run=run_save_milestone,
    ),
    ToolSpec(
        name="save_plan_item",
        label="Đang cập nhật việc",
        description=(
            "Thêm việc vào mốc (milestone_id, title) hoặc sửa việc (item_id): đánh dấu xong khi người dùng báo "
            "đã học, đã làm; đổi hạn, gắn link tài liệu, chuyển sang mốc khác."
        ),
        input_model=SavePlanItemInput,
        run=run_save_plan_item,
    ),
    ToolSpec(
        name="remove_plan_entry",
        label="Đang xóa khỏi kế hoạch",
        description="Xóa một mốc (kèm việc của nó) hoặc một việc khỏi kế hoạch khi người dùng yêu cầu rõ.",
        input_model=RemovePlanEntryInput,
        run=run_remove_plan_entry,
    ),
]
