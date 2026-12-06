"""Logic behind the public lead-capture form. Everything a stranger sends is untrusted: it is cleaned,
length-limited, rate limited, and only ever stored as plain text (never fed to the AI as instructions)."""

import hashlib
import hmac
import re
import secrets
import time
import unicodedata

from app.core.config import get_settings

MIN_FILL_SECONDS = 2  # a human can't read and fill a form faster than this; bots can
MAX_AGE_SECONDS = 2 * 3600  # a form left open longer than this must be reloaded
DAILY_CAP_PER_FORM = 200
MAX_FORMS_PER_ORG = 10


def new_slug() -> str:
    return secrets.token_urlsafe(24)  # 192 bits: not guessable, so a form is only reachable through its link


def _sig(slug: str, ts: int) -> str:
    key = get_settings().secret_key.encode()
    return hmac.new(key, f"leadform:{slug}:{ts}".encode(), hashlib.sha256).hexdigest()[:32]


def make_token(slug: str, now: float | None = None) -> str:
    ts = int(now if now is not None else time.time())
    return f"{ts}.{_sig(slug, ts)}"


def check_token(slug: str, token: str, now: float | None = None) -> str:
    """Returns 'ok', 'too_fast', 'expired' or 'invalid'."""
    try:
        raw_ts, sig = token.split(".", 1)
        ts = int(raw_ts)
    except (ValueError, AttributeError):
        return "invalid"
    if not hmac.compare_digest(sig, _sig(slug, ts)):
        return "invalid"
    age = (now if now is not None else time.time()) - ts
    if age < MIN_FILL_SECONDS:
        return "too_fast"
    if age > MAX_AGE_SECONDS:
        return "expired"
    return "ok"


_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f​-‏‪-‮⁦-⁩]")


def clean_text(value: str | None, *, multiline: bool = False) -> str | None:
    """Removes control and direction-override characters, normalises, collapses whitespace."""
    if value is None:
        return None
    text = unicodedata.normalize("NFKC", value)
    text = _CONTROL.sub("", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if multiline:
        text = re.sub(r"[ \t]+", " ", text)
        text = re.sub(r"\n{3,}", "\n\n", text)
    else:
        text = re.sub(r"\s+", " ", text)
    text = text.strip()
    return text or None


def clean_phone(value: str | None) -> str | None:
    """Keeps a plain phone number; returns None if it doesn't look like one (7 to 15 digits)."""
    text = clean_text(value)
    if not text:
        return None
    if not re.fullmatch(r"[0-9+\-() .]+", text):
        return None
    digits = re.sub(r"\D", "", text)
    if not 7 <= len(digits) <= 15:
        return None
    return text