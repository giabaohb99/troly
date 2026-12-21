"""API màn Agent: xem, tạm dừng, bật lại, chạy ngay, xóa. Tạo và sửa nhiệm vụ đi qua chat (thẻ duyệt)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.context import UserContext
from app.core.db import get_session
from app.core.errors import ok
from app.modules.agent import service

router = APIRouter()


class AgentPatch(BaseModel):
    status: Literal["active", "paused"]


@router.get("/agents")
def get_agents(
    user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    data = service.list_agents(session, user.user_id)
    return ok(data)


@router.patch("/agents/{agent_id}")
def patch_agent(
    agent_id: int,
    body: AgentPatch,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    data = service.set_status(session, user, agent_id, body.status)
    return ok(data)


@router.post("/agents/{agent_id}/run")
def run_agent(
    agent_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    data = service.run_now(session, user, agent_id)
    return ok(data, "Đã xếp chạy ngay.")


@router.delete("/agents/{agent_id}")
def remove_agent(
    agent_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    data = service.delete_agent(session, user, agent_id)
    return ok(data, "Đã xóa agent.")
