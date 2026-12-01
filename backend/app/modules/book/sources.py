"""Nguồn sách hợp pháp cho trợ lý (QĐ-65): Project Gutenberg (qua Gutendex) và Internet Archive.

Chỉ nhận sách hết bản quyền hoặc có giấy phép mở: Gutenberg đánh dấu `copyright: false`; Internet Archive có giấy
phép public domain hoặc Creative Commons, hoặc ghi `NOT_IN_COPYRIGHT`, hoặc xuất bản từ 1930 trở về trước. Bỏ mục
cho mượn có kiểm soát (inlibrary, printdisabled, access-restricted). Không nhận địa chỉ tải tùy ý: chỉ mã sách của
hai nguồn này, tải từ đúng tên miền của nguồn.
"""

import re
from urllib.parse import quote, urlparse

import httpx

from app.core.errors import AppError, ValidationError

TIMEOUT = httpx.Timeout(20.0, read=120.0)
MAX_BYTES = 100 * 1024 * 1024
HEADERS = {"User-Agent": "troly-assistant/1.0 (personal reading library)"}
PD_YEAR = 1930
RESTRICTED = {"inlibrary", "printdisabled", "lendinglibrary", "browserlending", "internetarchivebooks"}
ALLOWED_HOSTS = ("gutenberg.org", "gutendex.com", "archive.org")


class SourceError(AppError):
    status = 502
    code = "BOOK_SOURCE_ERROR"
    message = "Không lấy được sách từ nguồn, thử lại sau."


def _client() -> httpx.Client:
    return httpx.Client(timeout=TIMEOUT, headers=HEADERS, follow_redirects=True)


def _check_host(url: str) -> None:
    host = (urlparse(url).hostname or "").lower()
    if not any(host == h or host.endswith("." + h) for h in ALLOWED_HOSTS):
        raise SourceError("Nguồn tải không nằm trong danh sách được phép.")


def _get_json(url: str, params: dict | None = None) -> dict:
    _check_host(url)
    try:
        with _client() as c:
            r = c.get(url, params=params)
            _check_host(str(r.url))
            r.raise_for_status()
            return r.json()
    except httpx.HTTPError as exc:
        raise SourceError() from exc


def _download(url: str) -> bytes:
    _check_host(url)
    try:
        with _client() as c, c.stream("GET", url) as r:
            _check_host(str(r.url))
            r.raise_for_status()
            buf = bytearray()
            for chunk in r.iter_bytes():
                buf.extend(chunk)
                if len(buf) > MAX_BYTES:
                    raise ValidationError("Sách quá lớn (tối đa 100 MB).")
            return bytes(buf)
    except httpx.HTTPError as exc:
        raise SourceError() from exc


# ---------- Tìm ----------


def _gutenberg_item(item: dict) -> dict | None:
    if item.get("copyright") is not False:
        return None
    authors = ", ".join(a.get("name", "") for a in item.get("authors") or [] if a.get("name"))
    return {
        "ref": f"gutenberg:{item['id']}",
        "title": item.get("title"),
        "author": authors or None,
        "language": ",".join(item.get("languages") or []),
        "nguon": "Project Gutenberg",
        "ban_quyen": "Hết bản quyền (Gutenberg đánh dấu public domain)",
        "url": f"https://www.gutenberg.org/ebooks/{item['id']}",
    }


def search_gutenberg(query: str, limit: int) -> list[dict]:
    data = _get_json("https://gutendex.com/books", {"search": query})
    items = [_gutenberg_item(i) for i in data.get("results") or []]
    return [i for i in items if i][:limit]


def _ia_free(doc: dict) -> str | None:
    """Căn cứ hợp pháp của một mục Internet Archive, None nếu không đủ."""
    collections = doc.get("collection") or []
    collections = [collections] if isinstance(collections, str) else collections
    if RESTRICTED & set(collections) or str(doc.get("access-restricted-item", "")).lower() == "true":
        return None
    lic = str(doc.get("licenseurl") or "").lower()
    if "publicdomain" in lic:
        return "Public domain (giấy phép ghi trên Internet Archive)"
    if "creativecommons" in lic:
        return "Giấy phép Creative Commons"
    if str(doc.get("possible-copyright-status") or "").upper() == "NOT_IN_COPYRIGHT":
        return "Internet Archive ghi không còn bản quyền"
    year = re.match(r"\d{4}", str(doc.get("year") or doc.get("date") or ""))
    if year and int(year.group()) <= PD_YEAR:
        return f"Xuất bản năm {year.group()}, đã hết bản quyền"
    return None


def search_archive(query: str, limit: int) -> list[dict]:
    words = re.sub(r'[():"\\]', " ", query).strip()
    if not words:
        return []
    q = (
        f'(title:({words}) OR creator:({words})) AND mediatype:texts AND format:"Text PDF" '
        "AND -collection:inlibrary AND -collection:printdisabled AND -access-restricted-item:true"
    )
    fields = [
        "identifier",
        "title",
        "creator",
        "year",
        "date",
        "language",
        "licenseurl",
        "possible-copyright-status",
        "collection",
    ]
    data = _get_json(
        "https://archive.org/advancedsearch.php",
        {"q": q, "fl[]": fields, "rows": 40, "output": "json", "sort[]": "downloads desc"},
    )
    out = []
    for doc in (data.get("response") or {}).get("docs") or []:
        legal = _ia_free(doc)
        if not legal:
            continue
        creator = doc.get("creator")
        lang = doc.get("language")
        out.append(
            {
                "ref": f"archive:{doc['identifier']}",
                "title": doc.get("title"),
                "author": ", ".join(creator) if isinstance(creator, list) else creator,
                "language": ",".join(lang) if isinstance(lang, list) else lang,
                "nam": doc.get("year"),
                "nguon": "Internet Archive",
                "ban_quyen": legal,
                "url": f"https://archive.org/details/{doc['identifier']}",
            }
        )
        if len(out) >= limit:
            break
    return out


def search_free_books(query: str, limit: int = 8) -> dict:
    query = (query or "").strip()[:200]
    if not query:
        raise ValidationError("Cho biết tên sách hoặc tác giả cần tìm.")
    results, errors = [], []
    for name, fn in (("Project Gutenberg", search_gutenberg), ("Internet Archive", search_archive)):
        try:
            results.extend(fn(query, limit))
        except AppError:
            errors.append(name)
    return {"items": results, "nguon_loi": errors}


# ---------- Tải về ----------


def parse_ref(ref: str) -> tuple[str, str]:
    """`gutenberg:1342` hoặc `archive:<identifier>` thành (nguồn, url trang sách)."""
    ref = (ref or "").strip()
    m = re.fullmatch(r"gutenberg:(\d{1,7})", ref)
    if m:
        return "gutenberg", f"https://www.gutenberg.org/ebooks/{m.group(1)}"
    m = re.fullmatch(r"archive:([A-Za-z0-9._-]{1,120})", ref)
    if m:
        return "archive", f"https://archive.org/details/{m.group(1)}"
    raise ValidationError("Mã sách không đúng; dùng mã lấy từ find_free_books.")


def describe(source: str, page_url: str) -> dict:
    """Kiểm lại bản quyền trước khi nhận, trả tên, tác giả, ngôn ngữ."""
    ident = page_url.rstrip("/").rsplit("/", 1)[-1]
    if source == "gutenberg":
        item = _get_json(f"https://gutendex.com/books/{ident}")
        info = _gutenberg_item(item)
        if info is None:
            raise ValidationError("Sách này còn bản quyền nên không tải được.")
        lang = (item.get("languages") or [None])[0]
        return {"title": info["title"], "author": info["author"], "language": lang}
    meta = _get_json(f"https://archive.org/metadata/{quote(ident)}")
    doc = meta.get("metadata") or {}
    if not _ia_free(doc):
        raise ValidationError("Sách này chưa chắc hết bản quyền nên không tải được.")
    creator = doc.get("creator")
    lang = doc.get("language")
    return {
        "title": doc.get("title") if isinstance(doc.get("title"), str) else None,
        "author": ", ".join(creator) if isinstance(creator, list) else creator,
        "language": lang[0] if isinstance(lang, list) else lang,
    }


def _text_to_pdf(title: str, body: str) -> bytes:
    """Gutenberg hầu như chỉ có bản chữ: dựng PDF đơn giản để đọc chung trình đọc."""
    import os

    from fpdf import FPDF

    font_dir = os.environ.get("TROLY_FONT_DIR", "/usr/share/fonts/truetype/dejavu")
    pdf = FPDF(format="A5")
    pdf.set_margins(14, 14, 14)
    pdf.set_auto_page_break(True, 14)
    pdf.add_font("DejaVu", "", os.path.join(font_dir, "DejaVuSans.ttf"))
    pdf.set_title(title)
    pdf.add_page()
    pdf.set_font("DejaVu", "", 10.5)
    text = re.sub(r"\r\n?", "\n", body)
    # Gutenberg ngắt dòng cứng 70 ký tự: nối lại thành đoạn để chữ chảy theo khổ trang.
    paragraphs = [re.sub(r"\s*\n\s*", " ", p).strip() for p in re.split(r"\n\s*\n", text)]
    for p in paragraphs:
        if p:
            pdf.multi_cell(0, 5.6, p)
            pdf.ln(2.5)
    return bytes(pdf.output())


def download(source: str, page_url: str) -> tuple[bytes, str]:
    """Tải sách về dạng PDF: `(dữ liệu, tên tệp)`."""
    ident = page_url.rstrip("/").rsplit("/", 1)[-1]
    info = describe(source, page_url)
    name = re.sub(r"[^\w\- ]+", "", (info.get("title") or ident))[:80].strip() or ident
    if source == "gutenberg":
        item = _get_json(f"https://gutendex.com/books/{ident}")
        formats = item.get("formats") or {}
        pdf_url = formats.get("application/pdf")
        if pdf_url:
            return _download(pdf_url), f"{name}.pdf"
        txt = next(
            (formats[k] for k in formats if k.startswith("text/plain") and not formats[k].endswith(".zip")),
            None,
        )
        if not txt:
            raise ValidationError("Sách này không có bản tải về dùng được.")
        # Gutenberg khuyên máy tự động tải qua đường /cache/epub/; hỏng thì dùng đường trong danh mục.
        try:
            raw = _download(f"https://www.gutenberg.org/cache/epub/{ident}/pg{ident}.txt")
        except AppError:
            raw = _download(txt)
        body = raw.decode("utf-8", errors="replace")
        return _text_to_pdf(info.get("title") or name, body), f"{name}.pdf"
    meta = _get_json(f"https://archive.org/metadata/{quote(ident)}")
    files = [
        f
        for f in meta.get("files") or []
        if str(f.get("name", "")).lower().endswith(".pdf") and int(f.get("size") or 0) <= MAX_BYTES
    ]
    if not files:
        raise ValidationError("Sách này không có bản PDF tải được.")
    files.sort(key=lambda f: (f.get("format") != "Text PDF", -int(f.get("size") or 0)))
    url = f"https://archive.org/download/{quote(ident)}/{quote(files[0]['name'])}"
    return _download(url), f"{name}.pdf"
