import logging
import uuid
from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import SUSPENDED_MESSAGE, AuthContext, get_auth_context, get_auth_context_allow_suspended, issue_token, log_activity
from app.core.config import get_settings
from app.core.permissions import ROLE_LABELS
from app.db.tenancy import bind_tenant
from app.core.ratelimit import rate_limit
from app.core.security import (
    create_access_token,
    decode_email_verify_token,
    email_fingerprint_matches,
    create_mfa_token,
    create_reset_token,
    decode_reset_token,
    hash_password,
    reset_token_matches,
    verify_password,
)
from app.db.models import ActivityLog, Organization, OrganizationMember, Profile
from app.db.session import get_db
from app.services.branding import me_response
from app.services.email_provider import EmailSendError, get_email_provider
from app.services import verification
from app.schemas.auth import (
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    ResetPasswordRequest,
    LoginRequest,
    LoginResponse,
    CompanyOut,
    MeResponse,
    SwitchCompanyRequest,
    OrganizationOut,
    SignupRequest,
    TokenResponse,
    ResendVerificationResponse,
    VerifyEmailRequest,
)

router = APIRouter(prefix="/auth", tags=["auth"])
log = logging.getLogger(__name__)


@router.post("/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED, dependencies=[Depends(rate_limit("signup", 5))])
def signup(body: SignupRequest, db: Session = Depends(get_db)) -> TokenResponse:
    if db.scalar(select(Profile).where(Profile.email == body.email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")

    org = Organization(name=body.organization_name)
    user = Profile(
        email=body.email,
        full_name=body.full_name,
        password_hash=hash_password(body.password),
    )
    db.add_all([org, user])
    db.flush()
    bind_tenant(db, org.id)  # Row Level Security: this transaction belongs to the new organization
    db.add(OrganizationMember(organization_id=org.id, profile_id=user.id, role="owner"))
    db.add(
        ActivityLog(
            organization_id=org.id,
            actor_id=user.id,
            entity_type="organization",
            entity_id=org.id,
            action="organization.created",
        )
    )
    db.commit()
    try:
        verification.send_verification(user)
    except EmailSendError:
        pass  # the account exists; they can ask for the link again from inside the app
    return TokenResponse(access_token=create_access_token(str(user.id), str(org.id)))


@router.post("/login", response_model=LoginResponse, dependencies=[Depends(rate_limit("login", 10))])
def login(body: LoginRequest, db: Session = Depends(get_db)) -> LoginResponse:
    user = db.scalar(select(Profile).where(Profile.email == body.email))
    # Same message for "no such user" and "wrong password" on purpose.
    if not verify_password(body.password, user.password_hash if user else None):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect email or password")
    if user.totp_enabled:  # right password, but a second step is needed before any access is given
        return LoginResponse(mfa_required=True, mfa_token=create_mfa_token(str(user.id)))
    return LoginResponse(access_token=issue_token(db, user.id))


@router.post("/logout")
def logout(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> dict:
    # Tokens are stateless, so the browser discards its copy; we just record the event.
    log_activity(db, ctx, entity_type="auth", action="auth.logout")
    db.commit()
    return {"detail": "Logged out"}


@router.get("/me", response_model=MeResponse)
def me(ctx: AuthContext = Depends(get_auth_context_allow_suspended), db: Session = Depends(get_db)) -> MeResponse:
    org = db.get(Organization, ctx.organization_id)
    return me_response(ctx, org)


@router.get("/companies", response_model=list[CompanyOut])
def my_companies(ctx: AuthContext = Depends(get_auth_context_allow_suspended), db: Session = Depends(get_db)) -> list[CompanyOut]:
    """Every company the signed-in person belongs to. Only names and their own role: nothing from inside them."""
    if ctx.support_session is not None:
        return []  # an operator looking into one company has no business hopping between their own
    rows = db.execute(
        select(OrganizationMember, Organization)
        .join(Organization, Organization.id == OrganizationMember.organization_id)
        .where(OrganizationMember.profile_id == ctx.user.id)
        .order_by(Organization.name, Organization.id)
    ).all()
    return [
        CompanyOut(
            id=org.id, name=org.name, status=org.status, current=org.id == ctx.organization_id,
            role_label="Custom role" if m.custom_role_id else ROLE_LABELS.get(m.role, m.role.title()),
        )
        for m, org in rows
    ]


@router.post("/switch", response_model=TokenResponse, dependencies=[Depends(rate_limit("switch_company", 30))])
def switch_company(
    body: SwitchCompanyRequest, ctx: AuthContext = Depends(get_auth_context_allow_suspended), db: Session = Depends(get_db)
) -> TokenResponse:
    """A new token for another of the caller's own companies. Allowed from a suspended company, so nobody is stuck."""
    membership = db.scalar(
        select(OrganizationMember).where(
            OrganizationMember.profile_id == ctx.user.id, OrganizationMember.organization_id == body.organization_id
        )
    )
    if membership is None:  # a company you are not in looks exactly like one that doesn't exist
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Company not found")
    org = db.get(Organization, membership.organization_id)
    if org.status == "suspended":
        raise HTTPException(status.HTTP_403_FORBIDDEN, SUSPENDED_MESSAGE)
    bind_tenant(db, org.id)
    db.add(ActivityLog(organization_id=org.id, actor_id=ctx.user.id, entity_type="auth", entity_id=ctx.user.id, action="auth.company_switched"))
    db.commit()
    return TokenResponse(access_token=create_access_token(str(ctx.user.id), str(org.id), ctx.user.token_version))


GENERIC_RESET_MESSAGE = "If an account exists for that email, a password reset link has been sent."


@router.post("/forgot-password", response_model=ForgotPasswordResponse, dependencies=[Depends(rate_limit("forgot", 5))])
def forgot_password(body: ForgotPasswordRequest, db: Session = Depends(get_db)) -> ForgotPasswordResponse:
    """Always answers the same way, so it can't be used to find out which emails have accounts."""
    settings = get_settings()
    user = db.scalar(select(Profile).where(Profile.email == body.email))
    link = None
    if user:
        token = create_reset_token(str(user.id), user.password_hash)
        link = f"{settings.frontend_url.rstrip('/')}/reset-password?token={quote(token)}"
        provider = get_email_provider()
        try:
            provider.send(
                to=user.email,
                subject="Reset your Nexora AI password",
                body=f"Hi {user.full_name},\n\nUse this link to choose a new password. It expires in "
                f"{settings.password_reset_minutes} minutes and works once:\n\n{link}\n\n"
                "If you did not ask for this, you can ignore this email.",
                from_name="Nexora AI",
            )
        except EmailSendError:
            log.error("Could not send a password reset email")
        if not (settings.environment == "development" and provider.simulated):
            link = None
    return ForgotPasswordResponse(detail=GENERIC_RESET_MESSAGE, dev_reset_link=link)


@router.post("/reset-password", dependencies=[Depends(rate_limit("reset", 5))])
def reset_password(body: ResetPasswordRequest, db: Session = Depends(get_db)) -> dict:
    decoded = decode_reset_token(body.token)
    user = None
    if decoded:
        try:
            user = db.get(Profile, uuid.UUID(decoded[0]))
        except ValueError:
            user = None
    if decoded is None or user is None or not reset_token_matches(user.password_hash, decoded[1]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This reset link is invalid or has expired. Request a new one.")
    user.password_hash = hash_password(body.new_password)
    user.token_version += 1  # whoever was signed in with the old password is signed out
    user.email_verified_at = user.email_verified_at or datetime.now(timezone.utc)  # they opened a link sent there
    membership = db.scalar(select(OrganizationMember).where(OrganizationMember.profile_id == user.id))
    if membership:
        bind_tenant(db, membership.organization_id)
        db.add(
            ActivityLog(
                organization_id=membership.organization_id, actor_id=user.id, entity_type="auth", entity_id=user.id,
                action="auth.password_reset",
            )
        )
    db.commit()
    return {"detail": "Your password has been changed. You can sign in now."}


@router.post("/verify-email", dependencies=[Depends(rate_limit("verify_email", 10))])
def verify_email(body: VerifyEmailRequest, db: Session = Depends(get_db)) -> dict:
    decoded = decode_email_verify_token(body.token)
    user = None
    if decoded:
        try:
            user = db.get(Profile, uuid.UUID(decoded[0]))
        except ValueError:
            user = None
    if decoded is None or user is None or not email_fingerprint_matches(user.email, decoded[1]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This confirmation link is invalid or has expired. Ask for a new one.")
    if user.email_verified_at is None:  # opening the link twice is fine
        user.email_verified_at = datetime.now(timezone.utc)
        db.commit()
    return {"detail": "Your email address is confirmed."}


@router.post("/resend-verification", response_model=ResendVerificationResponse, dependencies=[Depends(rate_limit("resend_verify", 3))])
def resend_verification(ctx: AuthContext = Depends(get_auth_context)) -> ResendVerificationResponse:
    """Only ever to the caller's own address."""
    if ctx.support_session is not None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "A support view is read-only")
    if ctx.user.email_verified_at is not None:
        return ResendVerificationResponse(detail="Your email address is already confirmed.")
    if not verification.can_deliver():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Email sending is not set up on this server.")
    try:
        link = verification.send_verification(ctx.user)
    except EmailSendError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from None
    return ResendVerificationResponse(detail="We sent you a new confirmation link.", dev_verify_link=link)


@router.post("/sign-out-others", response_model=TokenResponse, dependencies=[Depends(rate_limit("sign_out_others", 5))])
def sign_out_others(ctx: AuthContext = Depends(get_auth_context_allow_suspended), db: Session = Depends(get_db)) -> TokenResponse:
    """Ends every sign-in of this account, then gives the caller a new token so this device stays in."""
    ctx.user.token_version += 1
    log_activity(db, ctx, entity_type="auth", action="auth.signed_out_everywhere", entity_id=ctx.user.id)
    db.commit()
    return TokenResponse(access_token=create_access_token(str(ctx.user.id), str(ctx.organization_id), ctx.user.token_version))
