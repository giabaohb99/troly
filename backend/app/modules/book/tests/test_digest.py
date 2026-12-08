import os

import pytest
from moto import mock_aws

from app.core import storage
from app.core.config import get_settings
from app.core.models import JobQueue
from app.modules.book import digest, service
from app.modules.book.models import BookDigest, BookDigestReport, BookPara
from app.modules.file import service as file_service

FONT_DIR = os.environ.get("TROLY_FONT_DIR", "/usr/share/fonts/truetype/dejavu")
PAGES = [
    (
        "Chương 1",
        "Lạm phát làm tiền mất giá. Hàng hóa trị giá 100 đô la năm 1973 có giá 230 đô la năm 1982. ",
    ),
    ("Chương 2", "Biên an toàn là khoảng cách giữa giá trị và giá mua. Nhà đầu tư cần biên an toàn. "),
    ("Chương 3", "Ngài Thị trường lúc vui lúc buồn; đừng làm theo ông ta. "),
]


@pytest.fixture
def s3(monkeypatch):
    import boto3

    with mock_aws():
        client = boto3.client("s3", region_name="us-east-1")
        client.create_bucket(Bucket=get_settings().r2_bucket)
        monkeypatch.setattr(storage, "_client", lambda: client)
        yield client


def _book(db, user, monkeypatch):
    from fpdf import FPDF

    from app.ai import extract as ai_extract

    monkeypatch.setattr(ai_extract, "extract_structured", lambda **kw: None)
    pdf = FPDF()
    pdf.add_font("DejaVu", "", os.path.join(FONT_DIR, "DejaVuSans.ttf"))
    for heading, body in PAGES:
        pdf.add_page()
        pdf.start_section(heading)
        pdf.set_font("DejaVu", "", 18)
        pdf.cell(0, 10, heading)
        pdf.ln(14)
        pdf.set_font("DejaVu", "", 11)
        pdf.multi_cell(0, 6, body * 12)
    f = file_service.store_generated_file(
        db, user.user_id, bytes(pdf.output()), "application/pdf", "s.pdf", "book"
    )
    b = service.create_book(db, user.user_id, file_id=f["id"])
    service.process_book(db, b.id)
    db.flush()
    return b


def _para(db, book_id, needle):
    rows = db.query(BookPara).filter_by(book_id=book_id).order_by(BookPara.i)
    return next(p.i for p in rows if needle in p.text)


def _fake_factory(p1, p2, calls):
    def fake(*, purpose, output_model, content, **kw):
        calls.append((output_model.__name__, kw.get("model")))
        if output_model is digest.ChapterNotes:
            return digest.ChapterNotes(
                title="Phần",
                points=[digest.NoteItem(text="Lạm phát làm tiền mất giá.", refs=[p1])],
                cards=[
                    digest.CardItem(
                        type="number",
                        title="100 đô thành 230 đô",
                        text="Mất giá",
                        quote="có giá 230 đô la năm 1982",
                        ref=p1,
                    ),
                    digest.CardItem(
                        type="concept", title="Bịa", text="x", quote="câu không có trong sách", ref=p1
                    ),
                ],
            )
        if output_model is digest.Essay:
            sent = digest.EssaySentence
            return digest.Essay(
                overview=[sent(text="Sách bàn về đầu tư.", refs=[])],
                parts=[
                    digest.EssayPart(
                        title="Lạm phát",
                        role="main",
                        chapters=[1],
                        paragraphs=[
                            digest.EssayParagraph(
                                sentences=[
                                    sent(text="100 đô năm 1973 thành 230 đô năm 1982.", refs=[p1]),
                                    sent(text="Giá tăng 300 lần.", refs=[p1]),
                                    sent(text="Biên an toàn giúp ít lỗ.", refs=[p2]),
                                    sent(text="Câu sai không sửa được.", refs=[p2]),
                                ]
                            )
                        ],
                    )
                ],
            )
        verdicts = []
        for chunk in content.split('<cau id="')[1:]:
            sid = chunk.split('"')[0]
            if "300 lần" in chunk:
                verdicts.append(digest.Verdict(id=sid, verdict="wrong", fixed="Giá tăng từ 100 lên 230 đô."))
            elif "Câu sai" in chunk:
                verdicts.append(digest.Verdict(id=sid, verdict="unsupported", fixed=None))
            else:
                verdicts.append(digest.Verdict(id=sid, verdict="ok", fixed=None))
        return digest.Verdicts(items=verdicts)

    return fake


def test_digest_pipeline_checks_numbers_quotes_and_coverage(db, user, s3, monkeypatch):
    b = _book(db, user, monkeypatch)
    p1, p2 = _para(db, b.id, "230 đô la"), _para(db, b.id, "Biên an toàn là")
    calls = []
    from app.ai import extract as ai_extract

    monkeypatch.setattr(ai_extract, "extract_structured", _fake_factory(p1, p2, calls))
    out = digest.start_digest(db, user, b.id)
    assert out["status"] == "processing"
    assert db.query(JobQueue).filter_by(kind="book_digest").count() == 1
    for stage in ("notes", "essay", "verify"):
        digest.run_stage(db, b.id, stage)
    got = digest.get_digest(db, user, b.id)
    assert got["status"] == "ready"
    texts = [s["text"] for part in got["content"]["parts"] for para in part["paragraphs"] for s in para]
    assert "Giá tăng từ 100 lên 230 đô." in texts and "Câu sai không sửa được." not in texts
    assert got["content"]["overview"][0]["check"] == "general"
    first = got["content"]["parts"][0]["paragraphs"][0][0]
    assert first["check"] == "ok" and first["refs"][0]["page"] == 1
    assert [c["title"] for c in got["content"]["cards"]] == ["100 đô thành 230 đô"]
    st = got["stats"]
    assert (st["sentences"], st["verified"], st["fixed"], st["general"], st["dropped"]) == (4, 3, 1, 1, 1)
    assert st["chapters_covered"] == 2 and st["chapters_total"] >= 2
    assert ("Essay", get_settings().ai_model_smart) in calls

    listing = service.list_books(db, user)
    assert listing["entries"][0]["book"]["digest"]["status"] == "ready"
    assert "[tr. 1]" in digest.digest_text(db, b.id)
    digest.report_sentence(db, user, b.id, first["id"], "sai năm")
    assert db.query(BookDigestReport).count() == 1
    assert digest.paragraphs(db, b.id, [p1])[0]["text"].startswith("Lạm phát")


def test_numbers_check():
    assert digest._numbers_ok("Năm 1973 giá 100 đô", "Năm 1973, hàng giá 100 đô la")
    assert not digest._numbers_ok("Giá 1.500 đô", "giá 150 đô")
    assert digest._numbers_ok("tăng 13,3%", "mức 13,3% năm 1979")
    assert digest._numbers_ok("không có số", "")


def test_api_digest(auth_client, db, user, s3, monkeypatch):
    b = _book(db, user, monkeypatch)
    r = auth_client.get(f"/api/v1/books/{b.id}/digest")
    assert r.json()["data"]["status"] == "none"
    r = auth_client.post(f"/api/v1/books/{b.id}/digest", json={})
    assert r.status_code == 200 and r.json()["data"]["status"] == "processing"
    assert db.get(BookDigest, b.id).kind == "knowledge"
    p = auth_client.get(f"/api/v1/books/{b.id}/paragraphs", params={"ids": "0,1"})
    assert p.status_code == 200 and len(p.json()["data"]["items"]) == 2


def test_fixed_sentence_drops_reviewer_words():
    assert digest._LEAK.sub("", "Nguồn nói giá tăng") == "giá tăng"
    assert digest._LEAK.sub("", "Theo đoạn nguồn, giá tăng") == "giá tăng"
    assert digest._LEAK.sub("", "Nguồn vốn dồi dào") == "Nguồn vốn dồi dào"


def test_notes_split_in_half_when_output_breaks(db, user, s3, monkeypatch):
    b = _book(db, user, monkeypatch)
    seen = []

    def fake(*, output_model, content, **kw):
        lines = content.split("\n\n", 1)[1].count("[p")
        seen.append(lines)
        if lines > 1:
            return None  # đầu ra hỏng khi phần quá dài
        return digest.ChapterNotes(title="Nửa", points=[digest.NoteItem(text="Ý", refs=[0])], cards=[])

    from app.ai import extract as ai_extract

    monkeypatch.setattr(ai_extract, "extract_structured", fake)
    digest.start_digest(db, user, b.id)
    out = digest.run_stage(db, b.id, "notes")
    assert out["notes"] >= 1 and len(seen) > out["chunks"]
