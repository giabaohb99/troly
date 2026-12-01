import os

import pytest
from moto import mock_aws

from app.core import storage
from app.core.config import get_settings
from app.core.errors import ValidationError
from app.modules.book import search, service
from app.modules.book.models import BookLookup, BookPara
from app.modules.file import service as file_service

FONT_DIR = os.environ.get("TROLY_FONT_DIR", "/usr/share/fonts/truetype/dejavu")
PAGES = [
    ("Lời mở đầu", "Sách nói về đầu tư. Nhà đầu tư cần biên an toàn khi mua."),
    (
        "Chương 1",
        "Biên an toàn là khoảng cách giữa giá trị nội tại và giá mua. Có biên an toàn thì sai vẫn ít lỗ.",
    ),
    ("Chương 2", "Ngài Thị trường lúc vui lúc buồn. Hãy nhớ biên an toàn khi thị trường hưng phấn."),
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
        calls.append((purpose, content))
        if output_model is search.Explanation:
            return search.Explanation(
                answer="Biên an toàn là khoảng cách giữa giá trị và giá mua.",
                enough=True,
                sections=["Chương 1"],
            )
        if output_model is service.BookMeta:
            return None
        return None

    from app.ai import extract as ai_extract

    monkeypatch.setattr(ai_extract, "extract_structured", fake)
    return calls


def _book(db, user):
    from fpdf import FPDF

    pdf = FPDF()
    pdf.add_font("DejaVu", "", os.path.join(FONT_DIR, "DejaVuSans.ttf"))
    for heading, body in PAGES:
        pdf.add_page()
        pdf.start_section(heading)
        pdf.set_font("DejaVu", "", 18)
        pdf.cell(0, 10, heading)
        pdf.ln(14)
        pdf.set_font("DejaVu", "", 11)
        pdf.multi_cell(0, 6, body)
    f = file_service.store_generated_file(
        db, user.user_id, bytes(pdf.output()), "application/pdf", "sach.pdf", "book"
    )
    b = service.create_book(db, user.user_id, file_id=f["id"])
    service.process_book(db, b.id)
    return b


def test_paragraphs_indexed_and_search_in_book(db, user, s3, fake_ai):
    b = _book(db, user)
    assert db.query(BookPara).filter_by(book_id=b.id).count() >= 6
    out = search.search_book(db, b.id, "bien an toan")
    assert out["total"] == 3 and [h["page"] for h in out["hits"]] == [1, 2, 3]
    assert out["hits"][1]["definition"] and not out["hits"][2]["definition"]
    assert "**" in out["hits"][0]["snippet"] and out["hits"][1]["section_title"] == "Chương 1"
    assert search.search_book(db, b.id, "thi truong")["total"] == 1
    with pytest.raises(ValidationError):
        search.search_book(db, b.id, "  ")


def test_library_search_and_occurrences_rank_definition_first(db, user, s3, fake_ai):
    b = _book(db, user)
    lib = search.search_library(db, "biên an toàn")
    assert lib[0]["book_id"] == b.id and lib[0]["count"] == 3 and len(lib[0]["hits"]) == 2
    occ = search.occurrences(db, b.id, "biên an toàn")
    assert occ[0]["page"] == 2 and occ[0]["definition"]
    assert any(o["first"] for o in occ)


def test_lookup_explains_once_then_uses_cache(db, user, s3, fake_ai):
    b = _book(db, user)
    para = search.search_book(db, b.id, "ngài thị trường")["hits"][0]["paragraph"]
    fake_ai.clear()
    first = search.lookup(db, user, b.id, "biên an toàn", para)
    assert first["explanation"].startswith("Biên an toàn") and not first["cached"]
    assert first["occurrences"][0]["definition"] and "text" not in first["occurrences"][0]
    assert [p for p, _ in fake_ai] == ["book_lookup"] and "[Đoạn đang đọc]" in fake_ai[0][1]
    again = search.lookup(db, user, b.id, "Biên  an toàn.", None)
    assert again["cached"] and len(fake_ai) == 1
    assert db.query(BookLookup).count() == 1
    missing = search.lookup(db, user, b.id, "trái phiếu chuyển đổi", None)
    assert missing["occurrences"] == [] and missing["explanation"] is None and len(fake_ai) == 1


def test_api_search_and_lookup(auth_client, db, user, s3, fake_ai):
    b = _book(db, user)
    r = auth_client.get(f"/api/v1/books/{b.id}/search", params={"q": "biên an toàn"})
    assert r.status_code == 200 and r.json()["data"]["total"] == 3
    r = auth_client.get("/api/v1/books/search", params={"q": "biên an toàn"})
    assert r.json()["data"]["items"][0]["book_id"] == b.id
    r = auth_client.post(f"/api/v1/books/{b.id}/lookup", json={"term": "biên an toàn"})
    assert r.status_code == 200 and r.json()["data"]["explanation"]
