import hashlib
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from app.core.config import get_settings

ALGORITHM = "HS256"

# Used to burn the same CPU time when an email doesn't exist, so login timing
# doesn't reveal which emails are registered.
_DUMMY_HASH = bcrypt.hashpw(b"not-a-real-password", bcrypt.gensalt()).decode()


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str | None) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), (password_hash or _DUMMY_HASH).encode()) and bool(
            password_hash
        )
    except ValueError:
        return False


def create_access_token(subject: str, organization_id: str | None = None, version: int = 0) -> str:
    """`organization_id` says which company this sign-in is for. It is signed by us, and the server still checks
    on every request that the person is a member of it, so it is a choice among their own companies and no more."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": subject,
        "tv": version,  # must match the account's token_version, or the token has been signed out
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
    }
    if organization_id:
        payload["org"] = organization_id
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_access_claims(token: str) -> tuple[str, str | None, int] | None:
    """(user id, company id or None, token version), or None if the token is invalid or expired."""
    try:
        payload = jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    if payload.get("purpose"):  # a password-reset token is not a login token
        return None
    sub, org = payload.get("sub"), payload.get("org")
    if not isinstance(sub, str):
        return None
    return sub, org if isinstance(org, str) else None, _version(payload)


def _version(payload: dict) -> int:
    value = payload.get("tv", 0)  # tokens from before this existed count as version 0
    return value if isinstance(value, int) else -1


def decode_access_token(token: str) -> str | None:
    """Returns the user id (subject) or None if the token is invalid/expired."""
    claims = decode_access_claims(token)
    return claims[0] if claims else None


def _fingerprint(password_hash: str) -> str:
    return hashlib.sha256(password_hash.encode()).hexdigest()[:16]


def create_reset_token(user_id: str, password_hash: str) -> str:
    """A short-lived token that can only be used to set a new password. It embeds a fingerprint of the
    CURRENT password hash, so it stops working the moment the password changes (single use)."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "purpose": "password-reset",
        "fp": _fingerprint(password_hash),
        "iat": now,
        "exp": now + timedelta(minutes=settings.password_reset_minutes),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_reset_token(token: str) -> tuple[str, str] | None:
    """Returns (user id, password fingerprint) or None. Login tokens are rejected here, and reset tokens
    are rejected by decode_access_token, because the two have different purposes."""
    try:
        payload = jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    if payload.get("purpose") != "password-reset" or not isinstance(payload.get("sub"), str):
        return None
    return payload["sub"], str(payload.get("fp", ""))


def reset_token_matches(password_hash: str, fingerprint: str) -> bool:
    return _fingerprint(password_hash) == fingerprint


MFA_MINUTES = 5
EMAIL_VERIFY_HOURS = 48


def create_mfa_token(user_id: str) -> str:
    """Handed out after a correct password when two-factor is on. It proves only "the password was right",
    works only on the code-check endpoint, and expires in a few minutes. It is not a login token."""
    now = datetime.now(timezone.utc)
    payload = {"sub": user_id, "purpose": "mfa", "iat": now, "exp": now + timedelta(minutes=MFA_MINUTES)}
    return jwt.encode(payload, get_settings().secret_key, algorithm=ALGORITHM)


def decode_mfa_token(token: str) -> str | None:
    try:
        payload = jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    sub = payload.get("sub")
    return sub if payload.get("purpose") == "mfa" and isinstance(sub, str) else None

def create_support_token(admin_id: str, session_id: str, expires_at: datetime, version: int = 0) -> str:
    """A platform operator's read-only pass into ONE company, valid until the session expires.
    purpose="support" means decode_access_token() rejects it, so it can never be used as a normal login."""
    payload = {"sub": admin_id, "sid": session_id, "purpose": "support", "tv": version, "iat": datetime.now(timezone.utc), "exp": expires_at}
    return jwt.encode(payload, get_settings().secret_key, algorithm=ALGORITHM)


def decode_support_token(token: str) -> tuple[str, str, int] | None:
    """(admin id, session id, token version), or None if this is not a valid support token."""
    try:
        payload = jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    if payload.get("purpose") != "support" or not isinstance(payload.get("sub"), str) or not isinstance(payload.get("sid"), str):
        return None
    return payload["sub"], payload["sid"], _version(payload)


def create_email_verify_token(user_id: str, email: str) -> str:
    """Proves someone can read this mailbox. Tied to the address, so it is useless if the address changes."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id, "purpose": "verify-email", "fp": _fingerprint(email.lower()),
        "iat": now, "exp": now + timedelta(hours=EMAIL_VERIFY_HOURS),
    }
    return jwt.encode(payload, get_settings().secret_key, algorithm=ALGORITHM)


def decode_email_verify_token(token: str) -> tuple[str, str] | None:
    try:
        payload = jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    if payload.get("purpose") != "verify-email" or not isinstance(payload.get("sub"), str):
        return None
    return payload["sub"], str(payload.get("fp", ""))


def email_fingerprint_matches(email: str, fingerprint: str) -> bool:
    return _fingerprint(email.lower()) == fingerprint
