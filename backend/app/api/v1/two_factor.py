"""Two-factor login with an authenticator app, plus one-time backup codes.

Flow: password OK -> (if two-factor is on) a short-lived mfa_token -> POST /auth/login/2fa with the code ->
the real access token. Turning it on needs the password and a first working code, so a typo can't lock
you out; turning it off or making new backup codes needs the password AND a code.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity
from app.core.config import get_settings
from app.core.ratelimit import limiter, rate_limit, too_many
from app.core.security import create_access_token, decode_mfa_token, verify_password
from app.db.models import ActivityLog, BackupCode, OrganizationMember, Profile, utcnow
from app.db.session import get_db
from app.db.tenancy import bind_tenant
from app.schemas.auth import CodeOnly, MfaLoginRequest, PasswordAndCode, PasswordOnly, TokenResponse
from app.services import totp

router = APIRouter(prefix="/auth", tags=["two-factor"])
BAD_CODE = "That code isn't right. Check your authenticator app, or use a backup code."


class TwoFactorStatus(BaseModel):
    enabled: bool
    backup_codes_left: int


class SetupOut(BaseModel):
    secret: str
    otpauth_uri: str


class BackupCodesOut(BaseModel):
    backup_codes: list[str]


def _left(db: Session, user: Profile) -> int:
    return db.scalar(select(func.count()).select_from(BackupCode).where(BackupCode.profile_id == user.id, BackupCode.used_at.is_(None))) or 0


def _throttle(user_id: uuid.UUID) -> None:
    """At most 8 code attempts per account per 10 minutes, so a six-digit code can't be guessed."""
    if get_settings().rate_limit_enabled:
        retry = limiter.hit(f"mfa-user:{user_id}", 8, 600)
        if retry:
            raise too_many(retry)


def _audit(db: Session, user: Profile, action: str, details: dict | None = None) -> None:
    m = db.scalar(select(OrganizationMember).where(OrganizationMember.profile_id == user.id).order_by(OrganizationMember.created_at))
    if m is None:
        return
    bind_tenant(db, m.organization_id)
    db.add(ActivityLog(organization_id=m.organization_id, actor_id=user.id, entity_type="auth", entity_id=user.id, action=action, details=details))


def check_second_factor(db: Session, user: Profile, code: str) -> str | None:
    """Returns 'totp' or 'backup' when the code is good (and marks it used), otherwise None. Does not commit."""
    if not user.totp_secret_enc:
        return None
    if totp.looks_like_backup(code):
        digest = totp.hash_backup(code)
        row = db.scalar(select(BackupCode).where(BackupCode.profile_id == user.id, BackupCode.code_hash == digest, BackupCode.used_at.is_(None)))
        if row is None:
            return None
        row.used_at = utcnow()
        return "backup"
    secret = totp.decrypt_secret(user.totp_secret_enc)
    step = totp.verify_code(secret, code, user.totp_last_step) if secret else None
    if step is None:
        return None
    user.totp_last_step = step  # this code can never be used again
    return "totp"


def _make_backup_codes(db: Session, user: Profile) -> list[str]:
    db.execute(delete(BackupCode).where(BackupCode.profile_id == user.id))
    codes = totp.new_backup_codes()
    db.add_all([BackupCode(profile_id=user.id, code_hash=totp.hash_backup(c)) for c in codes])
    return codes


def _need_password_and_code(db: Session, user: Profile, password: str, code: str) -> str:
    if not verify_password(password, user.password_hash):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your password isn't right.")
    _throttle(user.id)
    kind = check_second_factor(db, user, code)
    if kind is None:
        db.rollback()
        raise HTTPException(status.HTTP_403_FORBIDDEN, BAD_CODE)
    return kind


# ---------------------------------------------------------------- signing in
@router.post("/login/2fa", response_model=TokenResponse, dependencies=[Depends(rate_limit("login-2fa", 10))])
def login_with_code(body: MfaLoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    sub = decode_mfa_token(body.mfa_token)
    user = None
    if sub:
        try:
            user = db.get(Profile, uuid.UUID(sub))
        except ValueError:
            user = None
    if user is None or not user.totp_enabled:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This sign-in has expired. Please start again.")
    _throttle(user.id)
    kind = check_second_factor(db, user, body.code)
    if kind is None:
        db.rollback()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, BAD_CODE)
    if kind == "backup":
        _audit(db, user, "auth.backup_code_used", {"left": _left(db, user)})
    db.commit()
    return TokenResponse(access_token=create_access_token(str(user.id)))


# ---------------------------------------------------------------- managing it
@router.get("/2fa/status", response_model=TwoFactorStatus)
def two_factor_status(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> TwoFactorStatus:
    return TwoFactorStatus(enabled=ctx.user.totp_enabled, backup_codes_left=_left(db, ctx.user) if ctx.user.totp_enabled else 0)


@router.post("/2fa/setup", response_model=SetupOut, dependencies=[Depends(rate_limit("2fa-setup", 10))])
def setup(body: PasswordOnly, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> SetupOut:
    """Starts setup: makes a fresh secret. Nothing is enforced until a first code is confirmed (see /enable)."""
    user = ctx.user
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your password isn't right.")
    if user.totp_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-factor login is already on.")
    secret = totp.new_secret()
    user.totp_secret_enc = totp.encrypt_secret(secret)
    user.totp_last_step = None
    db.commit()
    return SetupOut(secret=secret, otpauth_uri=totp.otpauth_uri(secret, user.email))


@router.post("/2fa/enable", response_model=BackupCodesOut, dependencies=[Depends(rate_limit("2fa-enable", 10))])
def enable(body: CodeOnly, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> BackupCodesOut:
    user = ctx.user
    if user.totp_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-factor login is already on.")
    if not user.totp_secret_enc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Start setup first.")
    _throttle(user.id)
    secret = totp.decrypt_secret(user.totp_secret_enc)
    step = totp.verify_code(secret, body.code) if secret else None
    if step is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That code isn't right. Check the app and try the newest code.")
    user.totp_enabled = True
    user.totp_last_step = step
    codes = _make_backup_codes(db, user)
    log_activity(db, ctx, entity_type="auth", entity_id=user.id, action="auth.2fa_enabled")
    db.commit()
    return BackupCodesOut(backup_codes=codes)


@router.post("/2fa/disable", dependencies=[Depends(rate_limit("2fa-disable", 10))])
def disable(body: PasswordAndCode, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> dict:
    user = ctx.user
    if not user.totp_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-factor login isn't on.")
    _need_password_and_code(db, user, body.password, body.code)
    user.totp_enabled = False
    user.totp_secret_enc = None
    user.totp_last_step = None
    db.execute(delete(BackupCode).where(BackupCode.profile_id == user.id))
    log_activity(db, ctx, entity_type="auth", entity_id=user.id, action="auth.2fa_disabled")
    db.commit()
    return {"detail": "Two-factor login is off."}


@router.post("/2fa/backup-codes", response_model=BackupCodesOut, dependencies=[Depends(rate_limit("2fa-backup", 10))])
def new_codes(body: PasswordAndCode, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> BackupCodesOut:
    """Replaces all backup codes (the old ones stop working)."""
    user = ctx.user
    if not user.totp_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-factor login isn't on.")
    _need_password_and_code(db, user, body.password, body.code)
    codes = _make_backup_codes(db, user)
    log_activity(db, ctx, entity_type="auth", entity_id=user.id, action="auth.backup_codes_renewed")
    db.commit()
    return BackupCodesOut(backup_codes=codes)