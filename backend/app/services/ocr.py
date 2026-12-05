"""Reading text out of scanned PDF pages (pictures of text) with the open-source Tesseract engine.

OCR is optional. It needs two programs on the server: `pdftoppm` (from poppler, turns a PDF page
into a picture) and `tesseract`. When they are missing, `available()` is False and the caller
explains that to the user instead of failing mysteriously.

The PDF is untrusted, so: programs are started with an argument list (never a shell), each step has
a timeout, there is an overall time budget, only a bounded number of pages is read, and everything
happens in a temporary folder that is removed afterwards.
"""

import functools
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from app.core.config import get_settings


class OcrError(Exception):
    """OCR could not finish. The message is safe to show to the user."""


@functools.lru_cache(maxsize=1)
def _programs() -> tuple[str, str] | None:
    tesseract, pdftoppm = shutil.which("tesseract"), shutil.which("pdftoppm")
    return (tesseract, pdftoppm) if tesseract and pdftoppm else None


def available() -> bool:
    return get_settings().ocr_enabled and _programs() is not None


@functools.lru_cache(maxsize=1)
def languages() -> str:
    """English always; Hindi too when its language file is installed (Indian business documents mix both)."""
    programs = _programs()
    if not programs:
        return "eng"
    try:
        out = subprocess.run([programs[0], "--list-langs"], capture_output=True, text=True, timeout=15, check=False).stdout
    except (OSError, subprocess.SubprocessError):
        return "eng"
    installed = set(out.split())
    return "eng+hin" if {"eng", "hin"} <= installed else "eng"


# The child programs get only what they need to run (and Windows needs SYSTEMROOT/TEMP), never the
# app's secrets such as the database URL or API keys.
_ENV_ALLOWED = ("PATH", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "TESSDATA_PREFIX", "LD_LIBRARY_PATH")


def _child_env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k.upper() in _ENV_ALLOWED}
    env["OMP_THREAD_LIMIT"] = "1"  # one CPU thread: friendlier to a small shared server
    return env


def _run(args: list[str], timeout: float) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, timeout=max(1.0, timeout), check=False, env=_child_env())


def ocr_pages(pdf: bytes, page_numbers: list[int]) -> dict[int, str]:
    """Returns {page number: recognised text} for the requested 1-based pages."""
    programs = _programs()
    if not available() or programs is None:
        raise OcrError("OCR is not available on this server.")
    tesseract, pdftoppm = programs
    s = get_settings()
    started = time.monotonic()
    lang = languages()
    result: dict[int, str] = {}
    with tempfile.TemporaryDirectory(prefix="nexora-ocr-") as tmp:
        src = Path(tmp, "in.pdf")
        src.write_bytes(pdf)
        for n in page_numbers:
            left = s.ocr_total_timeout_seconds - (time.monotonic() - started)
            if left <= 0:
                raise OcrError("Reading the scanned pages took too long. Try a smaller scan.")
            stem = Path(tmp, f"p{n}")
            try:
                r = _run([pdftoppm, "-f", str(n), "-l", str(n), "-r", str(s.ocr_dpi), "-gray", "-png", str(src), str(stem)], min(s.ocr_page_timeout_seconds, left))
                images = sorted(Path(tmp).glob(f"p{n}-*.png"))
                if r.returncode != 0 or not images:
                    continue  # an unreadable page is skipped; the others may be fine
                t = _run([tesseract, str(images[0]), "stdout", "-l", lang, "--psm", "3"], min(s.ocr_page_timeout_seconds, left))
                text = t.stdout.decode("utf-8", errors="replace") if t.returncode == 0 else ""
                result[n] = text
            except subprocess.TimeoutExpired:
                raise OcrError("Reading the scanned pages took too long. Try a smaller scan.") from None
            finally:
                for f in Path(tmp).glob(f"p{n}-*.png"):
                    f.unlink(missing_ok=True)
    return result


def has_real_text(text: str) -> bool:
    """A page counts as readable when it has a few real letters or digits, not just stray marks."""
    return len(re.findall(r"\w", text)) >= 10