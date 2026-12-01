import os
import re

import pytest
from moto import mock_aws

from app.ai.schemas import ToolContext
from app.core import accounts, clock, storage
from app.core.config import get_settings
from app.core.context import UserContext
from app.core.errors import NotFoundError, ValidationError
from app.core.models import JobQueue
from app.modules.book import extract, service, sources, tools
from app.modules.book.models import Book, BookPara, BookScan, BookSection
from app.modules.file import service as file_service

FONT_DIR = os.environ.get("TROLY_FONT_DIR", "/usr/share/fonts/truetype/dejavu")
PAGES = [
    ("Lời mở đầu", "NHÀ ĐẦU TƯ THÔNG MINH\nBenjamin Graham viết cho người đầu tư bình thường."),
    ("Chương 1", "Đầu tư và đầu cơ khác nhau. Nhà đầu tư thông minh cần biên an toàn khi mua cổ phiếu."),
    ("Chương 2", "Lạm phát ảnh hưởng tới cổ phiếu và trái phiếu. Ngài Thị trường lúc vui lúc buồn."),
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
            series = "Mật Mã" in content
            return service.BookMeta(
                title="Mật Mã Tây Tạng" if series else "Nhà đầu tư thông minh",
                authors=["Hà Mã"] if series else ["Benjamin Graham"],
                translators=["Lục Hương"] if series else [],
                genre="Trinh thám - Phiêu lưu" if series else "Đầu tư - Tài chính",
                new_genre=False,
                description="Sách hay.",
                language="vi",
            )
        if output_model is service.SectionNotes:
            return service.SectionNotes(notes="- Biên an toàn")
        return service.BookSummary(summary="Sách dạy đầu tư giá trị.")

    from app.ai import extract as ai_extract

    monkeypatch.setattr(ai_extract, "extract_structured", fake)
    return calls


def _pdf(pages: list[tuple[str, str]], title: str | None = None, volumes: int = 0) -> bytes:
    from fpdf import FPDF

    pdf = FPDF()
    if title:
        pdf.set_title(title)
    pdf.add_font("DejaVu", "", os.path.join(FONT_DIR, "DejaVuSans.ttf"))
    for v in range(volumes or 1):
        if volumes:
            pdf.add_page()
            pdf.start_section(f"{title} - TẬP {v + 1}", level=0)
            pdf.set_font("DejaVu", "", 20)
            pdf.cell(0, 10, f"TẬP {v + 1}")
        for heading, body in pages:
            pdf.add_page()
            pdf.start_section(heading, level=1 if volumes else 0)
            pdf.set_font("DejaVu", "", 18)
            pdf.cell(0, 10, heading)
            pdf.ln(14)
            pdf.set_font("DejaVu", "", 11)
            pdf.multi_cell(0, 6, body)
    return bytes(pdf.output())


def _upload(
    db, user_id: int, data: bytes | None = None, name="Nha-dau-tu-thong-minh.pdf", purpose="book"
) -> int:
    out = file_service.store_generated_file(
        db, user_id, data or _pdf(PAGES), "application/pdf", name, purpose
    )
    return out["id"]


def _member(db, owner) -> UserContext:
    account, _temp = accounts.create_member(db, owner.user_id, "Mẹ", "methu", None, "Asia/Ho_Chi_Minh")
    return UserContext(user_id=account["id"], timezone="Asia/Ho_Chi_Minh", role="member")


def _ready(db, user, data: bytes | None = None, name="Nha-dau-tu-thong-minh.pdf") -> Book:
    b = service.create_book(db, user.user_id, file_id=_upload(db, user.user_id, data, name))
    service.process_book(db, b.id)
    return b


def test_extract_builds_clean_html_sections_and_pages():
    doc = extract.open_pdf(_pdf(PAGES + [("Chương 3", "<script>alert(1)</script> chữ thường & ký hiệu")]))
    out = extract.extract_range(doc, 1, doc.page_count, extract.range_outline(doc, 1, doc.page_count))
    assert out.page_count == 4 and len(out.sections) == 4
    assert [s.title for s in out.sections] == ["Lời mở đầu", "Chương 1", "Chương 2", "Chương 3"]
    html = "".join(s.html for s in out.sections)
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert '<h2 data-i="0" data-page="1">Lời mở đầu</h2>' in html
    assert out.sections[1].p_from == out.sections[0].p_to + 1
    assert "biên an toàn" in out.pages[1]


def test_upload_process_ai_meta_shared_with_member(db, user, s3, fake_ai):
    b = service.create_book(db, user.user_id, file_id=_upload(db, user.user_id))
    assert b.status == "processing" and b.title == "Nha dau tu thong minh"
    assert db.query(JobQueue).filter_by(kind="book_process").count() == 1
    result = service.process_book(db, b.id)
    assert result["sections"] == 3 and db.query(BookScan).count() == 0
    got = service.get_book(db, user, b.id)
    assert got["status"] == "ready" and got["meta_source"] == "ai" and got["genre"] == "Đầu tư - Tài chính"
    assert [a["name"] for a in got["authors"]] == ["Benjamin Graham"] and got["can_edit"]
    assert [s["title"] for s in got["sections"]] == ["Lời mở đầu", "Chương 1", "Chương 2"]
    assert fake_ai.count("book_metadata") == 1

    member = _member(db, user)
    listing = service.list_books(db, member)
    assert [e["book"]["id"] for e in listing["entries"]] == [b.id]
    seen = service.get_book(db, member, b.id)
    assert seen["can_edit"] is False and seen["progress"] is None
    assert "Graham" in service.get_section(db, b.id, 1)["html"]
    with pytest.raises(service.BookForbidden):
        service.update_book(db, member, b.id, {"genre": "Khác"})
    with pytest.raises(service.BookForbidden):
        service.delete_book(db, member, b.id)


def test_member_uploads_owner_and_uploader_can_edit(db, user, s3, fake_ai):
    member = _member(db, user)
    b = _ready(db, member)
    assert service.get_book(db, member, b.id)["can_edit"]
    edited = service.update_book(
        db, user, b.id, {"authors": ["Benjamin Graham", "Jason Zweig"], "genre": "Đầu tư"}
    )
    assert [a["name"] for a in edited["authors"]] == ["Benjamin Graham", "Jason Zweig"]
    assert edited["meta_source"] == "user" and edited["genre_pending"] is False
    author_id = edited["authors"][1]["id"]
    assert [e["book"]["id"] for e in service.list_books(db, user, author_id=author_id)["entries"]] == [b.id]
    assert [e["book"]["id"] for e in service.list_books(db, user, q="zweig")["entries"]] == [b.id]
    assert service.list_books(db, user, q="tieu thuyet")["entries"] == []
    # Người dùng đã sửa: xử lý lại không để AI ghi đè.
    service.process_book(db, b.id)
    assert service.get_book(db, user, b.id)["genre"] == "Đầu tư"


def test_progress_and_annotations_are_private(db, user, s3, fake_ai):
    b = _ready(db, user)
    member = _member(db, user)
    sec = service.get_book(db, user, b.id)["sections"][1]
    service.save_progress(db, user.user_id, b.id, sec["seq"], sec["p_from"] + 1, 2)
    hl = service.add_annotation(
        db,
        user.user_id,
        b.id,
        {
            "kind": "highlight",
            "section": sec["seq"],
            "start_p": sec["p_from"] + 1,
            "start_off": 5,
            "end_p": sec["p_from"] + 1,
            "end_off": 20,
            "color": "green",
            "quote": "và đầu cơ",
            "page": 2,
        },
    )
    service.update_annotation(db, user.user_id, b.id, hl["id"], {"note": "Ý chính"})
    first = service.add_annotation(db, user.user_id, b.id, {"kind": "bookmark", "section": 1, "start_p": 0})
    again = service.add_annotation(db, user.user_id, b.id, {"kind": "bookmark", "section": 1, "start_p": 0})
    assert first["id"] == again["id"]
    with pytest.raises(ValidationError):
        service.add_annotation(db, user.user_id, b.id, {"kind": "highlight", "section": 1, "start_p": 999})
    with pytest.raises(ValidationError):
        service.add_annotation(
            db, user.user_id, b.id, {"kind": "note", "section": 1, "start_p": 0, "note": " "}
        )

    mine = service.get_book(db, user, b.id)
    assert mine["progress"]["paragraph"] == sec["p_from"] + 1 and mine["notes_count"] == 2
    assert service.list_annotations(db, member.user_id, b.id) == []
    assert service.get_book(db, member, b.id)["progress"] is None
    with pytest.raises(NotFoundError):
        service.delete_annotation(db, member.user_id, b.id, hl["id"])
    notes = service.list_annotations(db, user.user_id, b.id)
    assert [n["kind"] for n in notes] == ["bookmark", "highlight"] and notes[1]["note"] == "Ý chính"


def test_series_split_by_volume_outline(db, user, s3, fake_ai):
    data = _pdf(PAGES, title="Mật Mã Tây Tạng (Bộ 2 Tập)", volumes=2)
    b = _ready(db, user, data, "Mật Mã Tây Tạng (Bộ 2 Tập) - Hà Mã & Lục Hương (dịch).pdf")
    vols = db.query(Book).filter(Book.series_id == b.series_id).order_by(Book.volume_no).all()
    assert [v.volume_no for v in vols] == [1, 2] and vols[0].id == b.id
    assert (vols[0].page_start, vols[0].page_end, vols[1].page_start) == (1, 4, 5)
    service.process_book(db, vols[1].id)
    assert fake_ai.count("book_metadata") == 1  # một lần cho cả bộ
    listing = service.list_books(db, user)
    [entry] = listing["entries"]
    assert entry["type"] == "series" and entry["series"]["title"] == "Mật Mã Tây Tạng"
    assert [v["title"] for v in entry["series"]["volumes"]] == [
        "Mật Mã Tây Tạng - Tập 1",
        "Mật Mã Tây Tạng - Tập 2",
    ]
    assert entry["series"]["volumes"][1]["translator"] == "Lục Hương"
    second = service.get_book(db, user, vols[1].id)
    assert [s["title"] for s in second["sections"]] == ["Lời mở đầu", "Chương 1", "Chương 2"]
    assert second["page_count"] == 4
    assert service.delete_book(db, user, vols[1].id) == 2
    assert service.list_books(db, user)["entries"] == []


def test_scan_runs_in_short_rounds(db, user, s3, fake_ai, monkeypatch):
    monkeypatch.setattr(service, "SCAN_SECONDS", -1)
    b = service.create_book(db, user.user_id, file_id=_upload(db, user.user_id))
    assert service.process_book(db, b.id) == {"scanned_to": 1}
    assert service.process_book(db, b.id, 2) == {"scanned_to": 2}
    done = service.process_book(db, b.id, 3)
    assert done["sections"] == 3 and db.get(Book, b.id).status == "ready"
    assert db.query(BookSection).filter_by(book_id=b.id).count() == 3


def test_tools_list_read_notes_summary_and_add_from_chat(db, user, s3, fake_ai):
    b = _ready(db, user)
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=clock.now())
    out = tools.run_list_books(ctx, tools.ListBooksInput(query=None, genre=None))
    assert out.result["sach"][0]["ten"] == "Nhà đầu tư thông minh"

    overview = tools.run_read_book(
        ctx, tools.ReadBookInput(book_id=b.id, query=None, page_from=None, page_to=None)
    )
    assert overview.actions[0]["screen"] == "book_reader"
    assert db.query(JobQueue).filter_by(kind="book_summary").count() == 1
    service.summarize_book(db, b.id, user.user_id)
    overview = tools.run_read_book(
        ctx, tools.ReadBookInput(book_id=b.id, query=None, page_from=None, page_to=None)
    )
    assert overview.result["tom_tat"].startswith("Sách dạy")
    found = tools.run_read_book(
        ctx, tools.ReadBookInput(book_id=b.id, query="lạm phát", page_from=None, page_to=None)
    )
    assert found.result["ket_qua"][0]["trang"] == 3

    service.add_annotation(
        db, user.user_id, b.id, {"kind": "note", "section": 1, "start_p": 0, "note": "Nhớ"}
    )
    notes = tools.run_list_book_notes(ctx, tools.BookNotesInput(book_id=None))
    assert notes.result["sach"][0]["ghi_chu"][0]["ghi"] == "Nhớ"

    chat_file = _upload(db, user.user_id, _pdf(PAGES[:1]), "sach-gui-chat.pdf", "chat_attachment")
    added = tools.run_add_book(ctx, tools.AddBookInput(ref=None, file_id=None))
    assert db.get(Book, added.result["book_id"]).file_id == chat_file


def test_add_free_book_by_ref(db, user, s3, fake_ai, monkeypatch):
    monkeypatch.setattr(
        sources,
        "describe",
        lambda s, u: {"title": "Pride and Prejudice", "author": "Austen, Jane", "language": "en"},
    )
    monkeypatch.setattr(
        sources, "download", lambda s, u: (_pdf([("Chapter 1", "It is a truth.")]), "Pride.pdf")
    )
    ctx = ToolContext(session=db, user=user, conversation_id=None, now=clock.now())
    out = tools.run_add_book(ctx, tools.AddBookInput(ref="gutenberg:1342", file_id=None))
    b = db.get(Book, out.result["book_id"])
    assert b.source == "gutenberg" and b.file_id is None
    service.process_book(db, b.id)
    db.flush()
    db.refresh(b)
    assert b.status == "ready" and b.file_id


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


def test_hints_and_people():
    assert service.hints_from_filename("Sapiens_ Luoc Su Loai Nguoi - Yuval Noah Harari.pdf") == {
        "title": "Sapiens: Luoc Su Loai Nguoi",
        "author": "Yuval Noah Harari",
    }
    assert service.hints_from_filename("5.Cổ phiếu thường.pdf")["title"] == "Cổ phiếu thường"
    assert service.split_people("Yuval Noah Harari & Nguyễn Thủy Chung (dịch)") == (
        ["Yuval Noah Harari"],
        ["Nguyễn Thủy Chung"],
    )


def test_import_cli_skips_duplicates(db, user, s3, fake_ai, tmp_path, capsys):
    from app import cli

    (tmp_path / "a.pdf").write_bytes(_pdf(PAGES))
    (tmp_path / "ghi-chu.txt").write_text("bỏ qua")
    assert cli.main(["import-books", str(tmp_path)]) == 0
    assert cli.main(["import-books", str(tmp_path)]) == 0
    assert db.query(Book).filter(Book.deleted_at.is_(None)).count() == 1
    assert "Bỏ qua (đã có" in capsys.readouterr().out


def test_api_endpoints(auth_client, db, user, s3, fake_ai):
    file_id = _upload(db, user.user_id)
    created = auth_client.post("/api/v1/books", json={"file_id": file_id})
    assert created.status_code == 201, created.text
    bid = created.json()["data"]["id"]
    service.process_book(db, bid)
    listing = auth_client.get("/api/v1/books", params={"q": "graham"}).json()["data"]
    assert [e["book"]["id"] for e in listing["entries"]] == [bid]
    section = auth_client.get(f"/api/v1/books/{bid}/sections/2").json()["data"]
    assert section["html"].startswith('<h2 data-i="')
    assert auth_client.get(f"/api/v1/books/{bid}/download").json()["data"]["url"].startswith("http")
    prog = auth_client.put(
        f"/api/v1/books/{bid}/progress", json={"section": 2, "paragraph": section["p_from"], "page": 2}
    )
    assert prog.status_code == 200, prog.text
    note = auth_client.post(
        f"/api/v1/books/{bid}/annotations",
        json={"kind": "highlight", "section": 2, "start_p": section["p_from"], "start_off": 0, "end_off": 5},
    )
    assert note.status_code == 201, note.text
    assert auth_client.get("/api/v1/books/authors").json()["data"]["items"][0]["name"] == "Benjamin Graham"
    assert auth_client.patch(f"/api/v1/books/{bid}", json={"approve_genre": True}).status_code == 200
    assert auth_client.delete(f"/api/v1/books/{bid}").json()["data"]["deleted"] == 1
    assert auth_client.get(f"/api/v1/books/{bid}").status_code == 404


def test_drop_cap_joins_the_line_beside_it():
    lines = [
        {"text": "T", "size": 22.5, "bold": False, "x0": 140, "x1": 152, "y0": 575, "y1": 599},
        {"text": "(1976)", "size": 11, "bold": False, "x0": 289, "x1": 322, "y0": 540, "y1": 560},
        {
            "text": "rác Mộc Cường Ba lại trêu ngươi ông",
            "size": 15,
            "bold": False,
            "x0": 160,
            "x1": 500,
            "y0": 577,
            "y1": 595,
        },
        {
            "text": "lần chần mãi không chịu nói.",
            "size": 15,
            "bold": False,
            "x0": 110,
            "x1": 400,
            "y0": 600,
            "y1": 618,
        },
    ]
    out = extract.merge_drop_caps(lines, 15)
    assert [ln["text"] for ln in out] == [
        "(1976)",
        "Trác Mộc Cường Ba lại trêu ngươi ông",
        "lần chần mãi không chịu nói.",
    ]
    # Chữ cái nhỏ cỡ thân bài (vd. "A" đứng riêng một dòng) thì không ghép.
    plain = [{**lines[0], "text": "A", "size": 15}, lines[2]]
    assert len(extract.merge_drop_caps(plain, 15)) == 2


def test_garbage_ocr_lines_and_ocr_only_for_scanned_books():
    assert extract._garbage("Ae al (®) =®")
    assert extract._garbage("~~ * | =")
    assert not extract._garbage("Trác Mộc Cường Ba lại trêu ngươi ông")
    doc = extract.open_pdf(_pdf(PAGES))
    assert extract.needs_ocr(doc, 1, doc.page_count) is False


def test_reprocess_keeps_notes_progress_and_meta(db, user, s3, fake_ai, monkeypatch):
    b = _ready(db, user)
    db.refresh(b)
    assert b.cover_file_id  # ảnh bìa dựng từ trang 1
    sec = service.get_book(db, user, b.id)["sections"][2]
    para = sec["p_from"] + 1
    service.save_progress(db, user.user_id, b.id, sec["seq"], para, 3)
    service.add_annotation(
        db,
        user.user_id,
        b.id,
        {
            "kind": "highlight",
            "section": sec["seq"],
            "start_p": para,
            "start_off": 0,
            "end_p": para,
            "end_off": 8,
        },
    )
    old_text = db.get(BookPara, (b.id, para)).text
    # Bản trích mới thêm một đoạn ở đầu sách: số đoạn dời, chữ đầu đoạn cũ thêm một ký tự (như sửa drop cap).
    real_build = extract.build

    def shifted(pages, outline=None):
        built = real_build(pages, outline)
        for s in built.sections:
            s.html = s.html.replace(old_text, "X" + old_text)
        first = built.sections[0]
        first.html = '<p data-i="0" data-page="1">Đoạn mới.</p>\n' + re.sub(
            r'data-i="(\d+)"', lambda m: f'data-i="{int(m[1]) + 1}"', first.html
        )
        for s in built.sections[1:]:
            s.html = re.sub(r'data-i="(\d+)"', lambda m: f'data-i="{int(m[1]) + 1}"', s.html)
            s.p_from, s.p_to = s.p_from + 1, s.p_to + 1
        first.p_to += 1
        return built

    monkeypatch.setattr(extract, "build", shifted)
    before = fake_ai.count("book_metadata")
    assert service.reprocess_all(db) == 1
    out = service.process_book(db, b.id, keep_meta=True)
    assert out["anchors_moved"] == 2 and fake_ai.count("book_metadata") == before
    [note] = service.list_annotations(db, user.user_id, b.id)
    assert (note["start_p"], note["start_off"], note["end_off"]) == (para + 1, 1, 9)
    assert service.get_book(db, user, b.id)["progress"]["paragraph"] == para + 1
    assert service.get_book(db, user, b.id)["title"] == "Nhà đầu tư thông minh"
