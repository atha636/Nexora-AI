"""Reading scanned PDFs. Logic tests use a stand-in for Tesseract so they run anywhere;
the end-to-end tests use the real programs and are skipped when they are not installed."""

import io
import shutil

import pytest

from app.services import extraction, ocr
from app.services.extraction import ExtractionError, extract_document
from tests.conftest import signup
from tests.helpers import make_pdf

HAS_TESSERACT = bool(shutil.which("tesseract") and shutil.which("pdftoppm"))
needs_tesseract = pytest.mark.skipif(not HAS_TESSERACT, reason="tesseract/pdftoppm not installed")


def scanned_pdf(lines_per_page: list[list[str]]) -> bytes:
    """A PDF whose pages are pictures of text, with no text layer: what a scanner produces."""
    from PIL import Image, ImageDraw, ImageFont

    font = ImageFont.load_default(size=44)
    images = []
    for lines in lines_per_page:
        img = Image.new("L", (1240, 1754), 255)
        draw = ImageDraw.Draw(img)
        for i, line in enumerate(lines):
            draw.text((100, 120 + i * 80), line, fill=0, font=font)
        images.append(img)
    buf = io.BytesIO()
    images[0].save(buf, "PDF", resolution=150, save_all=True, append_images=images[1:])
    return buf.getvalue()


@pytest.fixture
def fake_ocr(monkeypatch):
    """Pretends OCR is installed and reads the given text for each page."""
    calls: list[list[int]] = []

    def install(texts: dict[int, str]):
        monkeypatch.setattr(ocr, "available", lambda: True)

        def fake(pdf, numbers):
            calls.append(list(numbers))
            return {n: texts[n] for n in numbers if n in texts}

        monkeypatch.setattr(ocr, "ocr_pages", fake)
        return calls

    return install


def test_has_real_text():
    assert ocr.has_real_text("Refund policy: 30 days")
    assert ocr.has_real_text("नीति के अनुसार रिफंड")
    assert not ocr.has_real_text("~ . , ' |")
    assert not ocr.has_real_text("  \n ")


def test_scan_without_ocr_explains_what_is_missing(monkeypatch):
    monkeypatch.setattr(ocr, "available", lambda: False)
    with pytest.raises(ExtractionError, match="not set up on this server"):
        extract_document("pdf", make_pdf(["", ""]))


def test_text_pdf_never_calls_ocr(fake_ocr):
    calls = fake_ocr({})
    out = extract_document("pdf", make_pdf(["First page has plenty of words", "Second page too has words"]))
    assert calls == [] and out.ocr_pages == 0


def test_only_the_blank_pages_of_a_mixed_pdf_are_read(fake_ocr):
    calls = fake_ocr({2: "Scanned page two says refunds take 30 days"})
    out = extract_document("pdf", make_pdf(["Typed page one has real words", "", "Typed page three has real words"]))
    assert calls == [[2]]
    assert [p.number for p in out.pages] == [1, 2, 3]  # page numbers stay real, so citations stay right
    assert "refunds take 30 days" in out.pages[1].text
    assert out.ocr_pages == 1 and out.ocr_skipped == 0


def test_ocr_page_limit_is_enforced(fake_ocr, monkeypatch):
    s = extraction.get_settings().model_copy(update={"ocr_max_pages": 2})
    monkeypatch.setattr(extraction, "get_settings", lambda: s)
    calls = fake_ocr({n: f"Recognised text for scanned page {n}" for n in range(1, 6)})
    out = extract_document("pdf", make_pdf(["", "", "", "", ""]))
    assert calls == [[1, 2]]
    assert out.ocr_pages == 2 and out.ocr_skipped == 3
    assert [p.number for p in out.pages] == [1, 2]


def test_noise_from_ocr_is_not_treated_as_text(fake_ocr):
    fake_ocr({1: "~ . ,", 2: "A real sentence about delivery times"})
    out = extract_document("pdf", make_pdf(["", ""]))
    assert [p.number for p in out.pages] == [2] and out.ocr_pages == 1


def test_scan_where_nothing_can_be_read(fake_ocr):
    fake_ocr({1: "", 2: "~"})
    with pytest.raises(ExtractionError, match="no text could be read"):
        extract_document("pdf", make_pdf(["", ""]))


def test_ocr_timeout_becomes_a_friendly_error(monkeypatch):
    monkeypatch.setattr(ocr, "available", lambda: True)

    def slow(pdf, numbers):
        raise ocr.OcrError("Reading the scanned pages took too long. Try a smaller scan.")

    monkeypatch.setattr(ocr, "ocr_pages", slow)
    with pytest.raises(ExtractionError, match="took too long"):
        extract_document("pdf", make_pdf(["", ""]))


def test_ocr_can_be_switched_off(monkeypatch):
    s = ocr.get_settings().model_copy(update={"ocr_enabled": False})
    monkeypatch.setattr(ocr, "get_settings", lambda: s)
    assert ocr.available() is False


# ------------------------------------------------------------- real Tesseract
@needs_tesseract
def test_real_scan_is_read():
    pdf = scanned_pdf([["Refunds are accepted within thirty days.", "Shipping takes five business days."]])
    out = extract_document("pdf", pdf)
    text = out.pages[0].text.lower()
    assert out.ocr_pages == 1 and out.pages[0].number == 1
    assert "refunds" in text and "thirty days" in text and "shipping" in text


@needs_tesseract
def test_real_scan_with_two_pages_keeps_page_numbers():
    pdf = scanned_pdf([["Warranty covers manufacturing defects."], ["Returns need the original receipt."]])
    out = extract_document("pdf", pdf)
    assert [p.number for p in out.pages] == [1, 2]
    assert "warranty" in out.pages[0].text.lower() and "receipt" in out.pages[1].text.lower()


@needs_tesseract
def test_blank_scanned_page_gives_a_clear_error():
    with pytest.raises(ExtractionError, match="no text could be read"):
        extract_document("pdf", scanned_pdf([[]]))


@needs_tesseract
def test_uploading_a_scan_end_to_end(client):
    h = signup(client)
    pdf = scanned_pdf([["Our refund window is thirty days from delivery."]])
    r = client.post("/api/v1/documents/upload", headers=h, files={"file": ("scan.pdf", pdf, "application/pdf")})
    assert r.status_code == 202
    doc = client.get(f"/api/v1/documents/{r.json()['id']}", headers=h).json()
    assert doc["status"] == "ready", doc
    assert doc["ocr_pages"] == 1 and doc["chunk_count"] >= 1 and doc["page_count"] == 1


def test_ocr_runs_without_a_shell_and_cleans_up(monkeypatch, tmp_path):
    """Arguments go to the programs as a list, so a hostile file name or content cannot become a command."""
    seen = []

    def fake_run(args, timeout):
        seen.append(args)

        class R:
            returncode = 1
            stdout = b""

        return R()

    monkeypatch.setattr(ocr, "available", lambda: True)
    monkeypatch.setattr(ocr, "_programs", lambda: ("/usr/bin/tesseract", "/usr/bin/pdftoppm"))
    monkeypatch.setattr(ocr, "_run", fake_run)
    assert ocr.ocr_pages(b"%PDF-1.4", [1]) == {}
    assert seen and all(isinstance(a, list) and all(isinstance(x, str) for x in a) for a in seen)


def test_child_programs_do_not_inherit_secrets(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:hunter2@db/prod")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_secret")
    monkeypatch.setenv("JWT_SECRET", "s3cret")
    env = ocr._child_env()
    assert "PATH" in env and env["OMP_THREAD_LIMIT"] == "1"
    assert not any(k in env for k in ("DATABASE_URL", "GROQ_API_KEY", "JWT_SECRET"))
    assert "hunter2" not in " ".join(env.values())