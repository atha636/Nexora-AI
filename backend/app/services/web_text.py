"""Turn a downloaded web page into plain text for indexing. The page is untrusted, so scripts, styles and
page furniture (menus, footers, forms) are dropped and only readable text is kept."""

import re

from lxml import etree, html

_DROP = {"script", "style", "noscript", "nav", "header", "footer", "aside", "form", "iframe", "svg", "template", "button", "select", "head"}
_BLOCK = {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "table", "ul", "ol", "pre", "blockquote", "dd", "dt", "main"}


def html_to_text(data: bytes) -> tuple[str, str | None]:
    """Returns (text, page title)."""
    try:
        root = html.fromstring(data)
    except (etree.ParserError, etree.XMLSyntaxError, ValueError):
        return "", None
    title_el = root.find(".//title")
    title = re.sub(r"\s+", " ", title_el.text_content()).strip()[:120] if title_el is not None else None
    body = root.find(".//body")
    if body is None:
        body = root
    out: list[str] = []
    skip = 0
    for event, el in etree.iterwalk(body, events=("start", "end")):  # iterative: deeply nested pages cannot overflow the stack
        tag = el.tag if isinstance(el.tag, str) else None
        if event == "start":
            if skip or tag is None or tag in _DROP:
                skip += 1
                continue
            if tag in _BLOCK:
                out.append("\n")
            out.append(el.text or "")
        else:
            if skip:
                skip -= 1
                if skip == 0:
                    out.append(el.tail or "" if el is not body else "")
                continue
            if tag in _BLOCK:
                out.append("\n")
            if el is not body:
                out.append(el.tail or "")
    return "".join(out), title or None