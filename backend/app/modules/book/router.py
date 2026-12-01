"""Đường /books: kho sách PDF, vị trí đọc, ghi chú và highlight (QĐ-65)."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.context import UserContext
from app.core.db import get_session
from app.core.errors import ok
from app.modules.book import service

router = APIRouter(prefix="/books", tags=["book"])

Color = Literal["yellow", "green", "blue", "pink", "purple"]


class BookIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    file_id: int
    title: str | None = Field(default=None, max_length=300)
    author: str | None = Field(default=None, max_length=300)
    genre: str | None = Field(default=None, max_length=80)


class BookPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, max_length=300)
    author: str | None = Field(default=None, max_length=300)
    genre: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=3000)


class ProgressIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    page: int = Field(ge=1)
    offset: float = Field(default=0, ge=0, le=1)


class AnnotationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["bookmark", "highlight", "note"]
    page: int = Field(ge=1)
    color: Color | None = None
    quote: str | None = Field(default=None, max_length=5000)
    note: str | None = Field(default=None, max_length=5000)
    rects: list[list[float]] | None = None


class AnnotationPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    color: Color | None = None
    note: str | None = Field(default=None, max_length=5000)


@router.get("")
def get_books(
    q: str | None = Query(None, max_length=200),
    genre: str | None = Query(None, max_length=80),
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.list_books(session, user.user_id, q, genre))


@router.post("", status_code=201)
def post_book(
    body: BookIn, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(
        service.create_book(
            session,
            user.user_id,
            file_id=body.file_id,
            title=body.title,
            author=body.author,
            genre=body.genre,
        )
    )


@router.get("/{book_id}")
def get_book(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.get_book(session, user.user_id, book_id))


@router.patch("/{book_id}")
def patch_book(
    book_id: int,
    body: BookPatch,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.update_book(session, user.user_id, book_id, body.model_dump(exclude_unset=True)))


@router.delete("/{book_id}")
def delete_book(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    service.delete_book(session, user.user_id, book_id)
    return ok(None)


@router.post("/{book_id}/retry")
def post_retry(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.retry_book(session, user.user_id, book_id))


@router.get("/{book_id}/pdf")
def get_pdf(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> StreamingResponse:
    """Tệp PDF qua api (cùng tên miền với bản web, khỏi CORS của R2); app giữ bản sao trong bộ nhớ đệm."""
    body, length, mime = service.open_pdf(session, user.user_id, book_id)
    return StreamingResponse(
        body.iter_chunks(256 * 1024),
        media_type=mime,
        headers={"Content-Length": str(length), "Cache-Control": "private, max-age=86400"},
    )


@router.put("/{book_id}/progress")
def put_progress(
    book_id: int,
    body: ProgressIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.save_progress(session, user.user_id, book_id, body.page, body.offset))


@router.get("/{book_id}/annotations")
def get_annotations(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"items": service.list_annotations(session, user.user_id, book_id)})


@router.post("/{book_id}/annotations", status_code=201)
def post_annotation(
    book_id: int,
    body: AnnotationIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.add_annotation(session, user.user_id, book_id, body.model_dump()))


@router.patch("/{book_id}/annotations/{annotation_id}")
def patch_annotation(
    book_id: int,
    annotation_id: int,
    body: AnnotationPatch,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    changes = body.model_dump(exclude_unset=True)
    return ok(service.update_annotation(session, user.user_id, book_id, annotation_id, changes))


@router.delete("/{book_id}/annotations/{annotation_id}")
def delete_annotation(
    book_id: int,
    annotation_id: int,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    service.delete_annotation(session, user.user_id, book_id, annotation_id)
    return ok(None)
