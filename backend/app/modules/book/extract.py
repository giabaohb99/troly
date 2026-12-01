"""Trích chữ PDF thành HTML đọc được (QĐ-65): đoạn, tiêu đề, chương; tách bộ nhiều tập theo mục lục.

Dùng PyMuPDF (đọc nhanh, có cỡ chữ và vị trí từng dòng). HTML do máy chủ dựng từ chữ đã thoát ký tự, chỉ có
`<h2>`, `<h3>`, `<p>` với `data-i` (số thứ tự đoạn trong sách) và `data-page` (trang trong sách): không có thẻ
hay thuộc tính nào lấy từ tệp, nên sách người này tải lên hiện cho người khác vẫn an toàn.
"""

import html
import re
import statistics
import unicodedata
from collections import Counter
from dataclasses import dataclass, field

SECTION_TARGET_CHARS = 40_000
SECTION_MAX_CHARS = 120_000
PAGE_TEXT_MAX = 20_000
# Tên tập trong mục lục: "Tập 1", "MẬT MÃ TÂY TẠNG - TẬP 2", "Quyển III", "Volume 4". Không tính "Phần n", "Part n"
# (là phần trong một cuốn).
_VOLUME_RE = re.compile(r"(^|[\s:\-–—(])(tap|quyen|volume|vol\.)\s*([0-9]+|[ivxlc]+)\b")
_SENTENCE_END = tuple('.!?:;"”»)…')


def _plain(value: str) -> str:
    raw = (value or "").lower().replace("đ", "d")
    return "".join(c for c in unicodedata.normalize("NFD", raw) if not unicodedata.combining(c))


@dataclass
class Block:
    kind: str  # "h2" | "h3" | "p"
    text: str
    page: int  # trang trong sách (1 là trang đầu của tập)


@dataclass
class Section:
    seq: int
    title: str
    page_from: int
    page_to: int
    p_from: int
    p_to: int
    html: str
    chars: int


@dataclass
class Extracted:
    page_count: int
    pages: list[str]  # chữ thô từng trang (cho trợ lý tìm và đọc theo trang)
    sections: list[Section]
    outline: list[dict]  # [{title, page, level}] trang tính trong sách
    blocks: int = 0
    ocr_pages: int = 0
    meta: dict = field(default_factory=dict)


def open_pdf(data: bytes):
    import pymupdf

    return pymupdf.open(stream=data, filetype="pdf")


def pdf_meta(doc) -> dict:
    meta = doc.metadata or {}
    return {
        "title": (meta.get("title") or "").strip() or None,
        "author": (meta.get("author") or "").strip() or None,
    }


def detect_volumes(doc) -> list[dict]:
    """Bộ nhiều tập: mục lục cấp 1 có từ 2 mục dạng Tập n, Quyển n... Trả [{title, start, end}] (trang từ 1)."""
    toc = doc.get_toc(simple=True)
    top = [(t, p) for lvl, t, p in toc if lvl == 1 and p > 0]
    vols = [(t.strip(), p) for t, p in top if _VOLUME_RE.search(_plain(t))]
    if len(vols) < 2 or len(vols) < len(top) * 0.6:
        return []
    out = []
    for i, (title, start) in enumerate(vols):
        end = vols[i + 1][1] - 1 if i + 1 < len(vols) else doc.page_count
        # Trang trước tập 1 (bìa, trang tên sách) không vào bản đọc; bìa thành ảnh bìa của bộ.
        out.append({"title": title, "start": start, "end": max(end, start)})
    return out


def _ocr_textpage(page):
    """Trang chỉ có ảnh (sách quét): nhận chữ bằng Tesseract (tiếng Việt, tiếng Anh). Máy không có Tesseract thì bỏ."""
    if page.get_text("text").strip() or not page.get_images():
        return None
    try:
        return page.get_textpage_ocr(language="vie+eng", dpi=200, full=True)
    except Exception:
        return None


def needs_ocr(doc, start: int, end: int) -> bool:
    """Sách quét thật: quá nửa số trang không có chữ. Sách có sẵn chữ thì trang chỉ có ảnh (bìa, minh họa) bỏ qua,
    không nhận chữ (nhận chữ ảnh bìa ra toàn ký tự rác)."""
    pages = list(range(start, end + 1))
    step = max(1, len(pages) // 80)
    sample = pages[::step]
    empty = sum(1 for n in sample if len(doc[n - 1].get_text("text").strip()) < 10)
    return empty > len(sample) * 0.5


_JUNK = set("®©=~*|§¤¢£¥™<>{}[]^_@#$%&+")


def _garbage(text: str) -> bool:
    """Dòng nhận chữ hỏng (ảnh, hoa văn): ít chữ cái, nhiều ký hiệu lạ, hoặc toàn mẩu một hai ký tự."""
    chars = [c for c in text if not c.isspace()]
    if not chars:
        return True
    letters = sum(c.isalpha() for c in chars)
    junk = sum(c in _JUNK for c in chars)
    words = [w for w in text.split() if any(c.isalpha() for c in w)]
    short = sum(1 for w in words if len(w) <= 2)
    return letters < len(chars) * 0.6 or junk >= 2 or (len(words) >= 4 and short > len(words) * 0.7)


def render_cover(doc, page_no: int, width: int = 360) -> bytes:
    """Ảnh bìa JPEG nhỏ từ một trang (thường là trang 1 của tệp)."""
    import pymupdf

    page = doc[page_no - 1]
    zoom = width / max(page.rect.width, 1)
    return page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False).tobytes("jpeg", jpg_quality=80)


def _lines(page, ocr: bool = True) -> tuple[list[dict], bool]:
    tp = _ocr_textpage(page) if ocr else None
    d = page.get_text("dict", flags=0, textpage=tp) if tp is not None else page.get_text("dict", flags=0)
    out = []
    for b in d.get("blocks", []):
        if b.get("type") != 0:
            continue
        for ln in b.get("lines", []):
            spans = [s for s in ln.get("spans", []) if s.get("text", "").strip()]
            if not spans:
                continue
            text = "".join(s["text"] for s in ln["spans"]).strip()
            if tp is not None and _garbage(text):
                continue
            chars = sum(len(s["text"]) for s in spans)
            size = max(spans, key=lambda s: len(s["text"]))["size"]
            bold = sum(len(s["text"]) for s in spans if s.get("flags", 0) & 16) > chars / 2
            x0, y0, x1, y1 = ln["bbox"]
            out.append(
                {"text": text, "size": round(size, 1), "bold": bold, "x0": x0, "x1": x1, "y0": y0, "y1": y1}
            )
    return out, tp is not None


def _furniture_key(text: str) -> str:
    return re.sub(r"\d+", "#", _plain(text)).strip()


_CAP_RE = re.compile(r"^[\"“‘'«(]?[^\W\d_]$")


def merge_drop_caps(lines: list[dict], body: float) -> list[dict]:
    """Chữ cái lớn đầu chương (drop cap) PDF tách thành khối riêng: ghép vào đầu dòng ngay bên phải nó.

    Ví dụ bản calibre của Mật Mã Tây Tạng: khối 'T' cỡ 22,5 đứng trước, dòng "rác Mộc Cường Ba..." cỡ 15 cùng
    hàng bên phải. Không ghép được thì giữ nguyên.
    """
    out = list(lines)
    for cap in [ln for ln in lines if _CAP_RE.match(ln["text"]) and ln["text"][-1:].isupper()]:
        if cap["size"] < body * 1.25:
            continue
        targets = [
            ln
            for ln in out
            if ln is not cap
            and ln["x0"] >= cap["x1"] - 3
            and cap["y0"] - (cap["y1"] - cap["y0"]) <= ln["y0"] < cap["y1"]
            and ln["size"] < cap["size"]
        ]
        if not targets:
            continue
        target = min(targets, key=lambda ln: (not ln["text"][:1].islower(), ln["y0"], ln["x0"]))
        idx = out.index(target)
        out[idx] = {**target, "text": cap["text"] + target["text"], "x0": cap["x0"]}
        out.remove(cap)
    return out


def _join(prev: str, nxt: str) -> str:
    if prev.endswith("-") and len(prev) > 1 and prev[-2].isalpha() and nxt[:1].islower():
        return prev[:-1] + nxt
    return f"{prev} {nxt}"


def read_page(doc, page_no: int, ocr: bool = True) -> dict:
    """Bước 1, từng trang (trang tính trong tệp, từ 1): các dòng chữ kèm cỡ chữ, vị trí. Bản quét thì nhận chữ.
    Kết quả lưu tạm trong DB để việc nền chạy từng đợt ngắn rồi dựng sách ở bước 2."""
    page = doc[page_no - 1]
    lines, used_ocr = _lines(page, ocr)
    for ln in lines:
        for k in ("x0", "x1", "y0", "y1"):
            ln[k] = round(ln[k], 1)
    return {"h": round(page.rect.height or 1, 1), "lines": lines, "ocr": used_ocr}


def extract_range(
    doc, start: int, end: int, outline: list[dict] | None = None, ocr: bool = True
) -> Extracted:
    """Trích trang `start`..`end` (đánh số từ 1, gồm cả hai đầu) một lần: dùng cho bài kiểm và đọc thử."""
    return build([read_page(doc, no, ocr) for no in range(start, end + 1)], outline)


def build(pages: list[dict], outline: list[dict] | None = None) -> Extracted:
    """Bước 2: từ các dòng của mọi trang (thứ tự trong sách) dựng đoạn, tiêu đề, phần HTML và chữ từng trang."""
    page_lines: list[list[dict]] = [p["lines"] for p in pages]
    heights: list[float] = [p["h"] for p in pages]
    ocr_pages = sum(1 for p in pages if p.get("ocr"))

    # Dòng đầu trang, chân trang lặp lại (tên sách, số trang) thì bỏ. Tiêu đề chương (chữ to hơn, hoặc trùng mục
    # lục của trang đó) dù nằm sát mép trên vẫn giữ.
    all_sizes = Counter(ln["size"] for lines in page_lines for ln in lines for _ in range(len(ln["text"])))
    rough_body = all_sizes.most_common(1)[0][0] if all_sizes else 11.0
    outline_keys = {(o["page"], _plain(o["title"]).strip()[:40]) for o in outline or []}
    edge = Counter()
    for lines, h in zip(page_lines, heights, strict=True):
        for ln in lines:
            if ln["y0"] < h * 0.08 or ln["y1"] > h * 0.92:
                edge[_furniture_key(ln["text"])] += 1
    n_pages = max(len(page_lines), 1)
    repeated = {k for k, c in edge.items() if c >= max(3, n_pages * 0.15) and len(k) < 120}

    def is_furniture(ln: dict, h: float, page_no: int = 0) -> bool:
        at_edge = ln["y0"] < h * 0.08 or ln["y1"] > h * 0.92
        if not at_edge or ln["size"] > rough_body * 1.1:
            return False
        if (page_no, _plain(ln["text"]).strip()[:40]) in outline_keys:
            return False
        key = _furniture_key(ln["text"])
        return key in repeated or re.fullmatch(r"[#\s\-–—|.]*", key) is not None

    sizes = Counter()
    for no, (lines, h) in enumerate(zip(page_lines, heights, strict=True), start=1):
        for ln in lines:
            if not is_furniture(ln, h, no):
                sizes[ln["size"]] += len(ln["text"])
    body = sizes.most_common(1)[0][0] if sizes else 11.0

    # Chữ thô từng trang và các đoạn.
    pages_text: list[str] = []
    blocks: list[Block] = []
    titles = {}
    for o in outline or []:
        titles.setdefault(o["page"], []).append(_plain(o["title"]).strip())

    def heading_kind(text: str, size: float, bold: bool, page: int) -> str | None:
        plain = _plain(text).strip()
        if any(plain and (plain == t or plain.startswith(t[:40])) for t in titles.get(page, []) if t):
            return "h2"
        if len(text) > 120:
            return None
        if size >= body * 1.3:
            return "h2"
        if size >= body * 1.12 or (bold and len(text) < 90 and not text.endswith((".", ","))):
            return "h3"
        return None

    current: dict | None = None  # đoạn đang gom: {text, page, last_line}

    def flush() -> None:
        nonlocal current
        if current and current["text"].strip():
            blocks.append(Block("p", re.sub(r"\s+", " ", current["text"]).strip(), current["page"]))
        current = None

    for idx, (lines, h) in enumerate(zip(page_lines, heights, strict=True)):
        page_no = idx + 1
        kept = merge_drop_caps([ln for ln in lines if not is_furniture(ln, h, page_no)], rough_body)
        pages_text.append("\n".join(ln["text"] for ln in kept)[:PAGE_TEXT_MAX])
        if not kept:
            continue
        lefts = [ln["x0"] for ln in kept if len(ln["text"]) > 30]
        left = statistics.median(lefts) if lefts else min(ln["x0"] for ln in kept)
        rights = [ln["x1"] for ln in kept if len(ln["text"]) > 30]
        right = max(rights) if rights else max(ln["x1"] for ln in kept)
        width = max(right - left, 1)
        gaps = [
            b["y0"] - a["y1"]
            for a, b in zip(kept, kept[1:], strict=False)
            if 0 <= b["y0"] - a["y1"] < body * 3
        ]
        gap = statistics.median(gaps) if gaps else body * 0.4
        prev = None
        heading_buf: list[str] = []
        heading_kind_now = None
        for ln in kept:
            text = ln["text"]
            kind = heading_kind(text, ln["size"], ln["bold"], page_no)
            if kind:
                flush()
                if (
                    heading_buf
                    and prev is not None
                    and ln["y0"] - prev["y1"] < body * 1.5
                    and kind == heading_kind_now
                ):
                    heading_buf.append(text)
                else:
                    if heading_buf:
                        blocks.append(Block(heading_kind_now, " ".join(heading_buf), page_no))
                    heading_buf, heading_kind_now = [text], kind
                prev = ln
                continue
            if heading_buf:
                blocks.append(Block(heading_kind_now, " ".join(heading_buf), page_no))
                heading_buf, heading_kind_now = [], None
            new_para = current is None
            if current is not None:
                last = current["last"]
                same_page = last.get("_page") == page_no
                if same_page:
                    big_gap = ln["y0"] - last["y1"] > max(gap * 1.8, body * 0.6)
                    short_prev = last["x1"] < left + width * 0.78 and last["text"].endswith(_SENTENCE_END)
                    indent_start = ln["x0"] > left + body * 0.9 and last["text"].endswith(_SENTENCE_END)
                    new_para = big_gap or short_prev or indent_start
                else:
                    # Sang trang mới: nối tiếp nếu đoạn trước chưa hết câu.
                    ended = last["text"].endswith(_SENTENCE_END)
                    new_para = ended and (ln["x0"] > left + body * 0.9 or not text[:1].islower())
            if new_para:
                flush()
                current = {"text": text, "page": page_no}
            else:
                current["text"] = _join(current["text"].rstrip(), text.lstrip())
            current["last"] = {**ln, "_page": page_no}
            prev = ln
        if heading_buf:
            blocks.append(Block(heading_kind_now, " ".join(heading_buf), page_no))
    flush()

    sections = _sections(blocks, outline or [], len(pages))
    return Extracted(
        page_count=len(pages),
        pages=pages_text,
        sections=sections,
        outline=outline or [],
        blocks=len(blocks),
        ocr_pages=ocr_pages,
    )


def _render(blocks: list[tuple[int, Block]]) -> str:
    parts = []
    for i, b in blocks:
        parts.append(
            f'<{b.kind} data-i="{i}" data-page="{b.page}">{html.escape(b.text, quote=False)}</{b.kind}>'
        )
    return "\n".join(parts)


def _sections(blocks: list[Block], outline: list[dict], page_count: int) -> list[Section]:
    """Chia phần: theo mục lục (chương) nếu có, không thì theo tiêu đề lớn, mỗi phần khoảng 40.000 ký tự."""
    indexed = list(enumerate(blocks))
    cuts: set[int] = set()
    cut_titles: dict[int, str] = {}
    top_level = min((o["level"] for o in outline), default=None)
    total = sum(len(b.text) for b in blocks)
    starts: dict[int, str] = {}
    for o in outline:
        if o["level"] == top_level:
            starts.setdefault(o["page"], o["title"])
    # Chương dài (trung bình quá 60.000 ký tự) thì cắt thêm theo mục con để mỗi lần tải ít chữ.
    if starts and total / len(starts) > 60_000 and top_level is not None:
        for o in outline:
            if o["level"] == top_level + 1:
                starts.setdefault(o["page"], o["title"])
    if len(starts) >= 2:
        for page, title in sorted(starts.items()):
            first = next((i for i, b in indexed if b.page >= page), None)
            if first is not None:
                cut_titles.setdefault(first, title)
                if first:
                    cuts.add(first)
    groups: list[list[tuple[int, Block]]] = []
    buf: list[tuple[int, Block]] = []
    size = 0
    for i, b in indexed:
        boundary = i in cuts or (not cuts and b.kind == "h2" and size >= SECTION_TARGET_CHARS * 0.3)
        if buf and (
            boundary
            or size >= SECTION_MAX_CHARS
            or (not cuts and size >= SECTION_TARGET_CHARS and b.kind != "p")
        ):
            groups.append(buf)
            buf, size = [], 0
        buf.append((i, b))
        size += len(b.text)
    if buf:
        groups.append(buf)
    # Phần đầu quá ngắn (trang bìa, trang tên tập) gộp vào phần sau.
    front_matter = groups and groups[0][0][0] not in cut_titles
    if len(groups) >= 2 and front_matter and sum(len(b.text) for _, b in groups[0]) < 1500:
        groups[1] = groups[0] + groups[1]
        groups.pop(0)
    out = []
    prev_title = None
    for seq, grp in enumerate(groups, start=1):
        firsts = [cut_titles[i] for i, _ in grp if i in cut_titles]
        heading = firsts[-1] if firsts else None
        if heading is None and cuts and prev_title:
            heading = f"{prev_title} (tiếp)"  # chương quá dài bị cắt đôi
        heading = heading or next((b.text for _, b in grp if b.kind != "p"), None)
        first_page, last_page = grp[0][1].page, grp[-1][1].page
        title = heading[:160] if heading else f"Trang {first_page} tới {last_page}"
        prev_title = title.removesuffix(" (tiếp)")
        rendered = _render(grp)
        out.append(
            Section(
                seq=seq,
                title=title,
                page_from=first_page,
                page_to=last_page,
                p_from=grp[0][0],
                p_to=grp[-1][0],
                html=rendered,
                chars=sum(len(b.text) for _, b in grp),
            )
        )
    return out


def range_outline(doc, start: int, end: int) -> list[dict]:
    """Mục lục trong khoảng trang, trang tính lại từ 1; bỏ mục tên tập (đã thành tên sách)."""
    out = []
    for lvl, title, page in doc.get_toc(simple=True):
        if start <= page <= end and title.strip():
            out.append(
                {"title": re.sub(r"\s+", " ", title).strip()[:200], "page": page - start + 1, "level": lvl}
            )
    if out and sum(1 for o in out if _VOLUME_RE.search(_plain(o["title"]))) == 1 and out[0]["level"] == 1:
        out = [o for o in out if not (o["level"] == 1 and _VOLUME_RE.search(_plain(o["title"])))]
    if out:
        base = min(o["level"] for o in out)
        for o in out:
            o["level"] -= base
    return out[:500]


_PARA_RE = re.compile(r'<(h2|h3|p) data-i="(\d+)" data-page="(\d+)">(.*?)</\1>', re.S)


def section_paragraphs(section_html: str) -> list[tuple[str, int, int, str]]:
    """Đoạn của một phần HTML do `build` dựng: [(thẻ, data-i, data-page, chữ)]."""
    return [(m[1], int(m[2]), int(m[3]), html.unescape(m[4])) for m in _PARA_RE.finditer(section_html)]
