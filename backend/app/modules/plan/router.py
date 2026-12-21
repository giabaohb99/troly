from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.context import UserContext
from app.core.db import get_session
from app.core.errors import ok
from app.modules.plan import service

router = APIRouter()

PlanStatus = Literal["active", "paused", "done", "archived"]
StepStatus = Literal["todo", "doing", "done"]


class ItemIn(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    note: str | None = Field(default=None, max_length=4000)
    url: str | None = Field(default=None, max_length=2000)
    due_date: date | None = None


class MilestoneIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    note: str | None = Field(default=None, max_length=4000)
    target_date: date | None = None
    items: list[ItemIn] = Field(default_factory=list, max_length=service.MAX_STEPS)


class PlanIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    goal: str | None = Field(default=None, max_length=4000)
    due_date: date | None = None
    milestones: list[MilestoneIn] = Field(default_factory=list, max_length=service.MAX_STEPS)


class PlanPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    goal: str | None = Field(default=None, max_length=4000)
    due_date: date | None = None
    status: PlanStatus | None = None


class MilestonePatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    note: str | None = Field(default=None, max_length=4000)
    target_date: date | None = None
    status: StepStatus | None = None
    position: int | None = Field(default=None, ge=0)


class ItemPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    note: str | None = Field(default=None, max_length=4000)
    url: str | None = Field(default=None, max_length=2000)
    due_date: date | None = None
    status: StepStatus | None = None
    position: int | None = Field(default=None, ge=0)
    milestone_id: int | None = None


@router.get("/plans")
def list_plans(
    include_closed: bool = Query(default=False, alias="all"),
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok({"items": service.list_plans(session, user, include_closed=include_closed)})


@router.post("/plans", status_code=201)
def create_plan(
    body: PlanIn, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.create_plan(session, user, body.model_dump()))


@router.get("/plans/{plan_id}")
def get_plan(
    plan_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.get_plan(session, user, plan_id))


@router.patch("/plans/{plan_id}")
def update_plan(
    plan_id: int,
    body: PlanPatch,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.update_plan(session, user, plan_id, body.model_dump(exclude_unset=True)))


@router.delete("/plans/{plan_id}")
def delete_plan(
    plan_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    service.delete_plan(session, user, plan_id)
    return ok(None)


@router.post("/plans/{plan_id}/milestones", status_code=201)
def add_milestone(
    plan_id: int,
    body: MilestoneIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.add_milestone(session, user, plan_id, body.model_dump()))


@router.patch("/plan-milestones/{milestone_id}")
def update_milestone(
    milestone_id: int,
    body: MilestonePatch,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.update_milestone(session, user, milestone_id, body.model_dump(exclude_unset=True)))


@router.delete("/plan-milestones/{milestone_id}")
def delete_milestone(
    milestone_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    service.delete_milestone(session, user, milestone_id)
    return ok(None)


@router.post("/plan-milestones/{milestone_id}/items", status_code=201)
def add_item(
    milestone_id: int,
    body: ItemIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.add_item(session, user, milestone_id, body.model_dump()))


@router.patch("/plan-items/{item_id}")
def update_item(
    item_id: int,
    body: ItemPatch,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.update_item(session, user, item_id, body.model_dump(exclude_unset=True)))


@router.delete("/plan-items/{item_id}")
def delete_item(
    item_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    service.delete_item(session, user, item_id)
    return ok(None)
