"""Files the Chief attaches to an answer: a PDF or a Word document made from simple Markdown (headings,
lists, tables, bold, links), for a result the owner keeps or shares (a comparison, a plan, a summary).

Word comes from python-docx; PDF from Chrome's own print-to-PDF (the Chrome the bot browsers use), so
nothing new is installed.
"""

import html
import re
import subprocess
import tempfile
from pathlib import Path

FORMATS = ("pdf", "docx")
MAX_BODY = 40_000

_LINK = re.compile(r"\[([^\]]+)\]\((https?://[^\s)]+)\)")
_BOLD = re.compile(r"\*\*([^*]+)\*\*")


# ---------- Markdown, read into blocks ----------

def blocks(body: str) -> list[tuple]:
    """("h", level, text) | ("ul", [items]) | ("ol", [items]) | ("table", [rows]) | ("p", text)."""
    out: list[tuple] = []
    lines = (body or "").replace("\r\n", "\n").split("\n")
    i = 0
    while i < len(lines):
        line = lines[i].rstrip()
        if not line.strip():
            i += 1
            continue
        head = re.match(r"^(#{1,3})\s+(.*)$", line)
        if head:
            out.append(("h", len(head.group(1)), head.group(2).strip()))
            i += 1
            continue
        if line.lstrip().startswith("|"):
            rows = []
            while i < len(lines) and lines[i].lstrip().startswith("|"):
                cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):  # the |---| line
                    rows.append(cells)
                i += 1
            if rows:
                out.append(("table", rows))
            continue
        for kind, pattern in (("ul", r"^\s*[-*]\s+(.*)$"), ("ol", r"^\s*\d+[.)]\s+(.*)$")):
            if re.match(pattern, line):
                items = []
                while i < len(lines) and re.match(pattern, lines[i]):
                    items.append(re.match(pattern, lines[i]).group(1).strip())
                    i += 1
                out.append((kind, items))
                break
        else:
            text = [line.strip()]
            i += 1
            while i < len(lines) and lines[i].strip() and not re.match(r"^(#{1,3}\s|\s*[-*]\s|\s*\d+[.)]\s|\s*\|)", lines[i]):
                text.append(lines[i].strip())
                i += 1
            out.append(("p", " ".join(text)))
    return out


def _inline_html(text: str) -> str:
    """Bold and links, everything else escaped."""
    parts, last = [], 0
    for m in _LINK.finditer(text):
        parts.append(_bold_html(html.escape(text[last:m.start()])))
        parts.append(f'<a href="{html.escape(m.group(2), quote=True)}">{_bold_html(html.escape(m.group(1)))}</a>')
        last = m.end()
    parts.append(_bold_html(html.escape(text[last:])))
    return "".join(parts)


def _bold_html(escaped: str) -> str:
    return _BOLD.sub(r"<strong>\1</strong>", escaped)


def to_html(title: str, body: str) -> str:
    parts = [f"<h1>{html.escape(title)}</h1>"]
    for b in blocks(body):
        if b[0] == "h":
            level = min(b[1] + 1, 4)
            parts.append(f"<h{level}>{_inline_html(b[2])}</h{level}>")
        elif b[0] in ("ul", "ol"):
            parts.append(f"<{b[0]}>" + "".join(f"<li>{_inline_html(x)}</li>" for x in b[1]) + f"</{b[0]}>")
        elif b[0] == "table":
            head, *rest = b[1]
            parts.append("<table><thead><tr>" + "".join(f"<th>{_inline_html(c)}</th>" for c in head) + "</tr></thead><tbody>"
                         + "".join("<tr>" + "".join(f"<td>{_inline_html(c)}</td>" for c in r) + "</tr>" for r in rest)
                         + "</tbody></table>")
        else:
            parts.append(f"<p>{_inline_html(b[1])}</p>")
    return ("<!DOCTYPE html><html><head><meta charset='utf-8'><style>"
            "body{font-family:'Segoe UI','Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#0e1b2c;font-size:11pt;line-height:1.5;margin:28px 34px}"
            "h1{font-size:20pt;margin:0 0 14px}h2{font-size:14pt;margin:18px 0 6px}h3,h4{font-size:12pt;margin:14px 0 4px}"
            "table{border-collapse:collapse;width:100%;margin:8px 0;font-size:10pt}th,td{border:1px solid #d5dae2;padding:5px 7px;text-align:left;vertical-align:top}"
            "th{background:#f2f4f7}a{color:#1d4ed8}li{margin:2px 0}"
            "</style></head><body>" + "".join(parts) + "</body></html>")


# ---------- the two file kinds ----------

def to_pdf(title: str, body: str) -> bytes:
    from . import bot_browser

    chrome = bot_browser.chrome_path()
    if not chrome:
        raise RuntimeError("Chrome isn't installed, so I can't make a PDF. Ask for a Word file instead.")
    with tempfile.TemporaryDirectory(prefix="stackee-doc-") as folder:
        page, pdf = Path(folder) / "doc.html", Path(folder) / "doc.pdf"
        page.write_text(to_html(title, body), encoding="utf-8")
        subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", f"--user-data-dir={Path(folder) / 'profile'}",
                        f"--print-to-pdf={pdf}", page.as_uri()], capture_output=True, timeout=90)
        if not pdf.exists() or pdf.stat().st_size == 0:
            raise RuntimeError("Chrome didn't make the PDF.")
        return pdf.read_bytes()


def _add_runs(paragraph, text: str) -> None:
    """Bold and links in a Word paragraph (a link is a real, clickable hyperlink)."""
    from docx.opc.constants import RELATIONSHIP_TYPE
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    def plain(chunk: str) -> None:
        last = 0
        for m in _BOLD.finditer(chunk):
            if m.start() > last:
                paragraph.add_run(chunk[last:m.start()])
            paragraph.add_run(m.group(1)).bold = True
            last = m.end()
        if last < len(chunk):
            paragraph.add_run(chunk[last:])

    last = 0
    for m in _LINK.finditer(text):
        plain(text[last:m.start()])
        rel = paragraph.part.relate_to(m.group(2), RELATIONSHIP_TYPE.HYPERLINK, is_external=True)
        link = OxmlElement("w:hyperlink")
        link.set(qn("r:id"), rel)
        run = OxmlElement("w:r")
        props = OxmlElement("w:rPr")
        color, underline = OxmlElement("w:color"), OxmlElement("w:u")
        color.set(qn("w:val"), "1D4ED8")
        underline.set(qn("w:val"), "single")
        props.append(color)
        props.append(underline)
        run.append(props)
        words = OxmlElement("w:t")
        words.text = _BOLD.sub(r"\1", m.group(1))
        words.set(qn("xml:space"), "preserve")
        run.append(words)
        link.append(run)
        paragraph._p.append(link)
        last = m.end()
    plain(text[last:])


def to_docx(title: str, body: str) -> bytes:
    import io

    from docx import Document

    doc = Document()
    doc.add_heading(title, level=0)
    for b in blocks(body):
        if b[0] == "h":
            _add_runs(doc.add_heading("", level=min(b[1], 3)), b[2])
        elif b[0] in ("ul", "ol"):
            for item in b[1]:
                _add_runs(doc.add_paragraph(style="List Bullet" if b[0] == "ul" else "List Number"), item)
        elif b[0] == "table":
            width = max(len(r) for r in b[1])
            table = doc.add_table(rows=0, cols=width)
            table.style = "Table Grid"
            for n, row in enumerate(b[1]):
                cells = table.add_row().cells
                for j in range(width):
                    para = cells[j].paragraphs[0]
                    _add_runs(para, row[j] if j < len(row) else "")
                    if n == 0:
                        for run in para.runs:
                            run.bold = True
        else:
            _add_runs(doc.add_paragraph(), b[1])
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def make(document: dict, folder: Path) -> dict:
    """The file for {"title", "format": pdf|docx, "body": Markdown}, saved in the Chief's files: its entry."""
    from . import chat_files

    fmt = str(document.get("format") or "pdf").lower().lstrip(".")
    if fmt not in FORMATS:
        fmt = "pdf"
    title = " ".join(str(document.get("title") or "Document").split())[:80] or "Document"
    body = str(document.get("body") or "")[:MAX_BODY]
    # The title is printed on top already: a first heading that only repeats it goes.
    first = body.lstrip().split("\n", 1)
    if first and re.sub(r"^#+\s*", "", first[0]).strip().lower() == title.lower():
        body = first[1] if len(first) > 1 else ""
    if not body.strip():
        raise ValueError("The document was empty.")
    content = to_pdf(title, body) if fmt == "pdf" else to_docx(title, body)
    safe = re.sub(r"[^\w\- ]+", "", title).strip() or "Document"
    return chat_files.save_in(folder, f"{safe}.{fmt}", content)
