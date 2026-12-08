"""Đường /books: kho sách chung, HTML từng chương, vị trí đọc, ghi chú và highlight riêng từng người (QĐ-65)."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.context import UserContext
from app.core.db import get_session
from app.core.errors import ok
from app.modules.book import digest, search, service

router = APIRouter(prefix="/books", tags=["book"])

Color = Literal["yellow", "green", "blue", "pink", "purple"]


class BookIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    file_id: int


class BookPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, max_length=300)
    authors: list[str] | None = Field(default=None, max_length=10)
    translator: str | None = Field(default=None, max_length=300)
    genre: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=3000)
    series_title: str | None = Field(default=None, max_length=300)
    approve_genre: bool | None = None


class ProgressIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section: int = Field(ge=1)
    paragraph: int = Field(ge=0)
    page: int = Field(ge=1)


class AnnotationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["bookmark", "highlight", "note"]
    section: int = Field(ge=1)
    start_p: int = Field(ge=0)
    start_off: int = Field(default=0, ge=0)
    end_p: int | None = Field(default=None, ge=0)
    end_off: int = Field(default=0, ge=0)
    page: int | None = Field(default=None, ge=1)
    color: Color | None = None
    quote: str | None = Field(default=None, max_length=5000)
    note: str | None = Field(default=None, max_length=5000)


class LookupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: str = Field(min_length=1, max_length=200)
    paragraph: int | None = Field(default=None, ge=0)


class DigestIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    force: bool = False


class DigestReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sentence_id: str = Field(min_length=1, max_length=20)
    note: str | None = Field(default=None, max_length=1000)


class AnnotationPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    color: Color | None = None
    note: str | None = Field(default=None, max_length=5000)


@router.get("")
def get_books(
    q: str | None = Query(None, max_length=200),
    genre: str | None = Query(None, max_length=80),
    author_id: int | None = None,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.list_books(session, user, q, genre, author_id))


@router.get("/search")
def get_library_search(
    q: str = Query(min_length=1, max_length=200),
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    """Tìm trong nội dung mọi sách (QĐ-67)."""
    return ok({"items": search.search_library(session, q)})


@router.get("/authors")
def get_authors(
    user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"items": service.list_authors(session)})


@router.post("", status_code=201)
def post_book(
    body: BookIn, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    b = service.create_book(session, user.user_id, file_id=body.file_id)
    return ok(service.get_book(session, user, b.id))


@router.get("/{book_id}")
def get_book(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.get_book(session, user, book_id))


@router.get("/{book_id}/sections/{seq}")
def get_section(
    book_id: int,
    seq: int,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.get_section(session, book_id, seq))


@router.get("/{book_id}/search")
def get_book_search(
    book_id: int,
    q: str = Query(min_length=1, max_length=200),
    series: bool = False,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(search.search_book(session, book_id, q, whole_series=series))


@router.post("/{book_id}/lookup")
def post_lookup(
    book_id: int,
    body: LookupIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(search.lookup(session, user, book_id, body.term, body.paragraph))


@router.post("/{book_id}/lookup/web")
def post_lookup_web(
    book_id: int,
    body: LookupIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(search.lookup_web(session, user, book_id, body.term))


@router.get("/{book_id}/digest")
def get_digest(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    """Bài Cốt lõi (QĐ-69)."""
    return ok(digest.get_digest(session, user, book_id))


@router.post("/{book_id}/digest")
def post_digest(
    book_id: int,
    body: DigestIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(digest.start_digest(session, user, book_id, force=body.force))


@router.post("/{book_id}/digest/report")
def post_digest_report(
    book_id: int,
    body: DigestReportIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    digest.report_sentence(session, user, book_id, body.sentence_id, body.note)
    return ok(None)


@router.get("/{book_id}/paragraphs")
def get_paragraphs(
    book_id: int,
    ids: str = Query(max_length=200, pattern=r"^\d+(,\d+)*$"),
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok({"items": digest.paragraphs(session, book_id, [int(x) for x in ids.split(",")])})


@router.patch("/{book_id}")
def patch_book(
    book_id: int,
    body: BookPatch,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.update_book(session, user, book_id, body.model_dump(exclude_unset=True)))


@router.delete("/{book_id}")
def delete_book(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok({"deleted": service.delete_book(session, user, book_id)})


@router.post("/{book_id}/retry")
def post_retry(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.retry_book(session, user, book_id))


@router.get("/{book_id}/download")
def get_download(
    book_id: int, user: UserContext = Depends(get_current_user), session: Session = Depends(get_session)
) -> dict:
    return ok(service.download_pdf(session, book_id))


@router.put("/{book_id}/progress")
def put_progress(
    book_id: int,
    body: ProgressIn,
    user: UserContext = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict:
    return ok(service.save_progress(session, user.user_id, book_id, body.section, body.paragraph, body.page))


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
