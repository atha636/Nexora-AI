"""Two-factor authentication helpers: time-based one-time codes (RFC 6238, the kind Google Authenticator,
Microsoft Authenticator, Authy and 1Password make), secret encryption, and one-time backup codes.

Nothing here talks to the database or the network.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings

STEP_SECONDS = 30
DIGITS = 6
WINDOW = 1  # accept the previous and next 30-second code too, so a slightly wrong phone clock still works
BACKUP_CODE_COUNT = 10
_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"  # no look-alikes (0/o, 1/l/i)


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")  # 160 bits, as the RFC recommends


def _code_for(secret: str, step: int) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**DIGITS)
    return str(value).zfill(DIGITS)


def current_step(now: float | None = None) -> int:
    return int((time.time() if now is None else now) // STEP_SECONDS)


def code_at(secret: str, now: float | None = None) -> str:
    return _code_for(secret, current_step(now))


def verify_code(secret: str, code: str, last_used_step: int | None = None, now: float | None = None) -> int | None:
    """Returns the time step the code belongs to, or None. A step at or before `last_used_step` is refused,
    so a code that was already used (for example one an onlooker saw) can't be used a second time."""
    code = "".join(ch for ch in code if ch.isdigit())
    if len(code) != DIGITS:
        return None
    here = current_step(now)
    matched = None
    for step in range(here - WINDOW, here + WINDOW + 1):  # check all, so timing doesn't reveal which matched
        if hmac.compare_digest(_code_for(secret, step), code) and (last_used_step is None or step > last_used_step):
            matched = step
    return matched


def otpauth_uri(secret: str, account: str, issuer: str = "Nexora AI") -> str:
    label = quote(f"{issuer}:{account}", safe="")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(issuer, safe='')}&algorithm=SHA1&digits={DIGITS}&period={STEP_SECONDS}"


# ---------------------------------------------------------------- secrets at rest
def _fernet() -> Fernet:
    key = hashlib.sha256(b"nexora-totp-v1:" + get_settings().secret_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt_secret(secret: str) -> str:
    """The authenticator secret has to be readable by the server, so it is stored encrypted: a copy of the
    database alone is not enough to generate codes. (Changing SECRET_KEY invalidates stored secrets.)"""
    return _fernet().encrypt(secret.encode()).decode()


def decrypt_secret(token: str) -> str | None:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, ValueError):
        return None


# ---------------------------------------------------------------- backup codes
def new_backup_codes(n: int = BACKUP_CODE_COUNT) -> list[str]:
    def one() -> str:
        raw = "".join(secrets.choice(_ALPHABET) for _ in range(10))
        return f"{raw[:5]}-{raw[5:]}"  # about 50 bits each

    return [one() for _ in range(n)]


def normalize_backup(code: str) -> str:
    return "".join(ch for ch in code.lower() if ch.isalnum())


def hash_backup(code: str) -> str:
    key = get_settings().secret_key.encode()
    return hmac.new(key, b"backup:" + normalize_backup(code).encode(), hashlib.sha256).hexdigest()


def looks_like_backup(code: str) -> bool:
    return len(normalize_backup(code)) == 10 and not code.strip().isdigit()