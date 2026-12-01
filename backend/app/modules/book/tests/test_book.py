import os

import pytest
from moto import mock_aws

from app.ai.schemas import ToolContext
from app.core import accounts, clock, storage
from app.core.config import get_settings
from app.core.context import UserContext
from app.core.errors import NotFoundError, ValidationError
from app.core.models import JobQueue
from app.modules.book import service, sources, tools
from app.modules.book.models import Book
from app.modules.file import service as file_service

FONT_DIR = os.environ.get("TROLY_FONT_DIR", "/usr/share/fonts/truetype/dejavu")
PAGES = [
    "NHÀ ĐẦU TƯ THÔNG MINH\nBenjamin Graham",
    "Chương 1. Đầu tư và đầu cơ: nhà đầu tư thông minh cần biên an toàn.",
    "Chương 2. Lạm phát ảnh hưởng tới cổ phiếu và trái phiếu như thế nào.",
]


@pytest.fixture
def s3(monkeypatch):
    import boto3

    with mock_aws():
        client = boto3.client("s3", region_name="us-east-1")
        client.create_bucket(Bucket=get_settings().r2_bucket)
        monkeypatch.setattr(storage, "_client", lambda: client)
        yield client


@pytest.fixture
def fake_ai(monkeypatch):
    calls = []

    def fake(*, purpose, output_model, content, **kw):
        calls.append(purpose)
        if output_model is service.BookMeta:
            return service.BookMeta(
                title="Nhà đầu tư thông minh",
                author="Benjamin Graham",
                genre="Kinh tế - Tài chính",
                description="Sách kinh điển về đầu tư giá trị.",
                language="vi",
            )
        if output_model is service.SectionNotes:
            return service.SectionNotes(notes="- Biên an toàn\n- Lạm phát")
        return service.BookSummary(summary="Sách dạy đầu tư giá trị, biên an toàn.")

    from app.ai import extract

    monkeypatch.setattr(extract, "extract_structured", fake)
    return calls


def _pdf(pages: list[str]) -> bytes:
    from fpdf import FPDF

    pdf = FPDF()
    pdf.add_font("DejaVu", "", os.path.join(FONT_DIR, "DejaVuSans.ttf"))
    pdf.set_font("DejaVu", "", 12)
    for i, body in enumerate(pages):
        pdf.add_page()
        pdf.start_section(f"Phần {i + 1}")
        pdf.multi_cell(0, 8, body)
    return bytes(pdf.output())


def _upload(db, user_id: int, name="Nha-dau-tu-thong-minh.pdf", purpose="book") -> int:
    data = _pdf(PAGES)
    out = file_service.store_generated_file(db, user_id, data, "application/pdf", name, purpose)
    return out["id"]


def _ready_book(db, user, fake_ai) -> dict:
    book = service.create_book(db, user.user_id, file_id=_upload(db, user.user_id))
    service.process_book(db, book["id"])
    return service.get_book(db, user.user_id, book["id"])


def test_upload_process_suggest_and_queue_summary(db, user, s3, fake_ai):
    file_id = _upload(db, user.user_id)
    book = service.create_book(db, user.user_id, file_id=file_id)
    assert book["status"] == "processing" and book["title"] == "Nha dau tu thong minh"
    assert db.query(JobQueue).filter_by(user_id=user.user_id, kind="book_process").count() == 1

    result = service.process_book(db, book["id"])
    assert result == {"pages": 3, "text_pages": 3}
    got = service.get_book(db, user.user_id, book["id"])
    assert got["status"] == "ready" and got["page_count"] == 3 and got["has_text"]
    assert (got["title"], got["author"], got["genre"]) == (
        "Nhà đầu tư thông minh",
        "Benjamin Graham",
        "Kinh tế - Tài chính",
    )
    assert [o["page"] for o in got["outline"]] == [1, 2, 3]
    assert db.query(JobQueue).filter_by(user_id=user.user_id, kind="book_summary").count() == 1

    service.summarize_book(db, book["id"])
    got = service.get_book(db, user.user_id, book["id"])
    assert got["summary"].startswith("Sách dạy đầu tư giá trị") and "Trang 1 tới 3" in got["summary"]
    assert fake_ai.count("book_extract") == 1


def test_same_file_twice_and_non_pdf_rejected(db, user, s3, fake_ai):
    file_id = _upload(db, user.user_id)
    service.create_book(db, user.user_id, file_id=file_id)
    with pytest.raises(ValidationError):
        service.create_book(db, user.user_id, file_id=file_id)
    with pytest.raises(file_service.UnsupportedFileType):
        file_service.create_upload(db, user.user_id, "a.docx", file_service.DOCX, 10, "book", None)
    up = file_service.create_upload(
        db, user.user_id, "to.pdf", "application/pdf", 90 * 1024 * 1024, "book", None
    )
    assert up["file_id"]
    with pytest.raises(file_service.PayloadTooLarge):
        file_service.create_upload(
            db, user.user_id, "to.pdf", "application/pdf", 90 * 1024 * 1024, "document", None
        )


def test_user_edit_wins_over_ai_and_search_without_accents(db, user, s3, fake_ai):
    book = service.create_book(db, user.user_id, file_id=_upload(db, user.user_id))
    service.update_book(db, user.user_id, book["id"], {"title": "Nhà đầu tư thông minh", "genre": "Đầu tư"})
    service.process_book(db, book["id"])
    got = service.get_book(db, user.user_id, book["id"])
    assert got["genre"] == "Đầu tư" and got["author"] is None
    assert "book_extract" not in fake_ai

    assert [b["id"] for b in service.list_books(db, user.user_id, q="dau tu")["items"]] == [book["id"]]
    assert service.list_books(db, user.user_id, q="tieu thuyet")["items"] == []
    listing = service.list_books(db, user.user_id, genre="Đầu tư")
    assert len(listing["items"]) == 1 and listing["genres"][0]["count"] == 1


def test_progress_annotations_and_text(db, user, s3, fake_ai):
    book = _ready_book(db, user, fake_ai)
    bid = book["id"]
    service.save_progress(db, user.user_id, bid, 2, 0.4)
    assert service.get_book(db, user.user_id, bid)["progress"]["page"] == 2
    with pytest.raises(ValidationError):
        service.save_progress(db, user.user_id, bid, 9, 0)

    hl = service.add_annotation(
        db,
        user.user_id,
        bid,
        {
            "kind": "highlight",
            "page": 2,
            "color": "green",
            "quote": "biên an toàn",
            "rects": [[0.1, 0.2, 0.3, 0.02]],
        },
    )
    service.add_annotation(
        db, user.user_id, bid, {"kind": "note", "page": 3, "note": "Đọc lại phần lạm phát"}
    )
    first = service.add_annotation(db, user.user_id, bid, {"kind": "bookmark", "page": 1})
    again = service.add_annotation(db, user.user_id, bid, {"kind": "bookmark", "page": 1})
    assert first["id"] == again["id"]
    with pytest.raises(ValidationError):
        service.add_annotation(
            db, user.user_id, bid, {"kind": "highlight", "page": 1, "rects": [[2, 0, 1, 1]]}
        )
    service.update_annotation(db, user.user_id, bid, hl["id"], {"note": "Ý quan trọng", "color": "pink"})
    notes = service.list_annotations(db, user.user_id, bid)
    assert [(n["kind"], n["page"]) for n in notes] == [("bookmark", 1), ("highlight", 2), ("note", 3)]
    assert notes[1]["color"] == "pink" and notes[1]["note"] == "Ý quan trọng"

    hits = service.search_pages(db, user.user_id, "bien an toan", bid)
    assert hits and hits[0]["page"] == 2
    text = service.read_pages(db, user.user_id, bid, 2, 3)
    assert "[Trang 2]" in text["text"] and "Lạm phát" in text["text"] and not text["con_trang_sau"]


def test_member_has_own_library(db, user, s3, fake_ai):
    book = _ready_book(db, user, fake_ai)
    account, _temp = accounts.create_member(db, user.user_id, "Mẹ", "methu", None, "Asia/Ho_Chi_Minh")
    member = UserContext(user_id=account["id"], timezone="Asia/Ho_Chi_Minh", role="member")
    assert service.list_books(db, member.user_id)["items"] == []
    with pytest.raises(NotFoundError):
        service.get_book(db, member.user_id, book["id"])
    with pytest.raises(NotFoundError):
        service.add_annotation(db, member.user_id, book["id"], {"kind": "bookmark", "page": 1})
    assert service.search_pages(db, member.user_id, "biên an toàn") == []


def test_delete_book_soft_deletes_file(db, user, s3, fake_ai):
    book = _ready_book(db, user, fake_ai)
    service.delete_book(db, user.user_id, book["id"])
    with pytest.raises(NotFoundError):
        service.get_book(db, user.user_id, book["id"])
    with pytest.raises(NotFoundError):
        file_service.get_file(db, user.user_id, book["file_id"])


def test_tools_list_read_notes_and_add_from_chat(db, user, s3, fake_ai):
    book = _ready_book(db, user, fake_ai)
    service.summarize_book(db, book["id"])
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=clock.now())

    out = tools.run_list_books(ctx, tools.ListBooksInput(query=None, genre=None))
    assert out.result["sach"][0]["ten"] == "Nhà đầu tư thông minh"
    assert out.result["the_loai"] == [{"ten": "Kinh tế - Tài chính", "so_sach": 1}]

    overview = tools.run_read_book(
        ctx, tools.ReadBookInput(book_id=book["id"], query=None, page_from=None, page_to=None)
    )
    assert (
        overview.result["tom_tat"].startswith("Sách dạy") and overview.actions[0]["screen"] == "book_reader"
    )
    found = tools.run_read_book(
        ctx, tools.ReadBookInput(book_id=book["id"], query="lạm phát", page_from=None, page_to=None)
    )
    assert found.result["ket_qua"][0]["page"] == 3

    service.add_annotation(
        db, user.user_id, book["id"], {"kind": "note", "page": 2, "note": "Nhớ biên an toàn"}
    )
    notes = tools.run_list_book_notes(ctx, tools.BookNotesInput(book_id=None))
    assert notes.result["sach"][0]["ghi_chu"][0]["ghi"] == "Nhớ biên an toàn"

    chat_file = _upload(db, user.user_id, "sach-gui-chat.pdf", "chat_attachment")
    added = tools.run_add_book(ctx, tools.AddBookInput(ref=None, file_id=None))
    assert db.get(Book, added.result["book_id"]).file_id == chat_file


def test_add_free_book_by_ref_queues_download(db, user, s3, fake_ai, monkeypatch):
    monkeypatch.setattr(
        sources,
        "describe",
        lambda source, url: {"title": "Pride and Prejudice", "author": "Austen, Jane", "language": "en"},
    )
    monkeypatch.setattr(
        sources, "download", lambda source, url: (_pdf(["Chapter 1. It is a truth"]), "Pride.pdf")
    )
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=clock.now())
    out = tools.run_add_book(ctx, tools.AddBookInput(ref="gutenberg:1342", file_id=None))
    b = db.get(Book, out.result["book_id"])
    assert (
        b.source == "gutenberg"
        and b.source_url == "https://www.gutenberg.org/ebooks/1342"
        and b.file_id is None
    )

    service.process_book(db, b.id)
    db.refresh(b)
    assert b.status == "ready" and b.file_id and b.page_count == 1


def test_sources_only_accept_free_books(monkeypatch):
    assert sources._ia_free({"licenseurl": "http://creativecommons.org/publicdomain/mark/1.0/"})
    assert sources._ia_free({"possible-copyright-status": "NOT_IN_COPYRIGHT"})
    assert sources._ia_free({"year": "1925"})
    assert sources._ia_free({"year": "1985"}) is None
    assert sources._ia_free({"year": "1900", "collection": ["inlibrary", "texts"]}) is None
    with pytest.raises(ValidationError):
        sources.parse_ref("https://evil.example/book.pdf")
    with pytest.raises(sources.SourceError):
        sources._check_host("https://libgen.example/x.pdf")

    monkeypatch.setattr(
        sources,
        "_get_json",
        lambda url, params=None: {
            "results": [
                {
                    "id": 1,
                    "title": "Free",
                    "authors": [{"name": "A"}],
                    "copyright": False,
                    "languages": ["en"],
                },
                {"id": 2, "title": "Not free", "authors": [], "copyright": True, "languages": ["en"]},
            ]
        },
    )
    assert [i["ref"] for i in sources.search_gutenberg("x", 5)] == ["gutenberg:1"]


def test_api_endpoints(auth_client, db, user, s3, fake_ai):
    file_id = _upload(db, user.user_id)
    created = auth_client.post("/api/v1/books", json={"file_id": file_id})
    assert created.status_code == 201, created.text
    bid = created.json()["data"]["id"]
    service.process_book(db, bid)

    listing = auth_client.get("/api/v1/books", params={"q": "graham"}).json()["data"]
    assert [b["id"] for b in listing["items"]] == [bid]
    pdf = auth_client.get(f"/api/v1/books/{bid}/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert (
        auth_client.put(f"/api/v1/books/{bid}/progress", json={"page": 3, "offset": 0.5}).status_code == 200
    )
    note = auth_client.post(
        f"/api/v1/books/{bid}/annotations",
        json={
            "kind": "highlight",
            "page": 1,
            "color": "yellow",
            "quote": "Graham",
            "rects": [[0.1, 0.1, 0.2, 0.03]],
        },
    )
    assert note.status_code == 201, note.text
    aid = note.json()["data"]["id"]
    assert (
        auth_client.patch(f"/api/v1/books/{bid}/annotations/{aid}", json={"note": "hay"}).status_code == 200
    )
    detail = auth_client.get(f"/api/v1/books/{bid}").json()["data"]
    assert detail["progress"]["page"] == 3 and detail["notes_count"] == 1
    patched = auth_client.patch(f"/api/v1/books/{bid}", json={"genre": "Đầu tư"}).json()["data"]
    assert patched["genre"] == "Đầu tư"
    assert auth_client.delete(f"/api/v1/books/{bid}/annotations/{aid}").status_code == 200
    assert auth_client.delete(f"/api/v1/books/{bid}").status_code == 200
    assert auth_client.get(f"/api/v1/books/{bid}").status_code == 404
