"""Invite links: an admin invites a teammate by email address and role, and gets a link to send them.

Security: the link holds a random secret (256 bits); only its SHA-256 hash is stored. A link works once, expires
after 7 days and can be revoked. The public endpoints answer one generic 404 for a wrong, expired, used or revoked
link so nobody can probe which exist. Roles above what the inviter may grant are refused (only the owner can invite
an admin), and "owner" can never be granted. Emails are not sent by the app: it shows the link to copy.
"""

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, log_activity, require_permission
from app.core.config import get_settings
from app.core.ratelimit import rate_limit
from app.core.security import create_access_token, hash_password, verify_password
from app.core.permissions import ROLE_LABELS, clean
from app.db.models import ActivityLog, Invitation, Organization, OrganizationMember, Profile, Role
from app.api.v1.two_factor import _throttle, check_second_factor
from app.services import roles as rules
from app.services.plans import ensure_room
from app.db.session import get_db
from app.db.tenancy import bind_invite_hash, bind_tenant
from app.schemas.auth import (
    InviteJoin,
    LoginResponse,
    InviteAccept,
    InviteCreate,
    InviteCreated,
    InviteInfo,
    InviteOut,
    TokenResponse,
)

team_router = APIRouter(prefix="/team/invites", tags=["team"])
public_router = APIRouter(prefix="/invites", tags=["invites"])

INVITE_DAYS = 7
_NOT_FOUND = HTTPException(status.HTTP_404_NOT_FOUND, "This invitation link isn't valid any more")


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)  # SQLite returns naive datetimes


def _label(db: Session, i: Invitation) -> str:
    if i.custom_role_id:
        r = db.get(Role, i.custom_role_id)
        if r:
            return r.name
    return ROLE_LABELS.get(i.role, i.role.title())


def _out(db: Session, i: Invitation) -> InviteOut:
    return InviteOut(
        id=i.id, email=i.email, role=i.role, role_label=_label(db, i), custom_role_id=i.custom_role_id,
        expires_at=i.expires_at, created_at=i.created_at,
    )


@team_router.get("", response_model=list[InviteOut])
def list_invites(ctx: AuthContext = Depends(require_permission("team.manage")), db: Session = Depends(get_db)) -> list[InviteOut]:
    """Invitations still waiting: not used, not cancelled, not expired."""
    now = datetime.now(timezone.utc)
    rows = db.scalars(
        select(Invitation)
        .where(
            Invitation.organization_id == ctx.organization_id,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
        )
        .order_by(Invitation.created_at.desc())
    ).all()
    return [_out(db, i) for i in rows if _aware(i.expires_at) > now]


@team_router.post(
    "",
    response_model=InviteCreated,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("invite_create", 30))],
)
def create_invite(
    body: InviteCreate, ctx: AuthContext = Depends(require_permission("team.manage")), db: Session = Depends(get_db)
) -> InviteCreated:
    base, custom = rules.resolve_assignment(db, ctx, body.role, body.custom_role_id)
    # Someone with an account elsewhere can be invited; they prove it is theirs with their password when joining.
    if db.scalar(
        select(OrganizationMember.id)
        .join(Profile, Profile.id == OrganizationMember.profile_id)
        .where(OrganizationMember.organization_id == ctx.organization_id, Profile.email == body.email)
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "This person is already in your company")

    now = datetime.now(timezone.utc)
    # One live invitation per address: sending a new one cancels the old link.
    for old in db.scalars(
        select(Invitation).where(
            Invitation.organization_id == ctx.organization_id,
            Invitation.email == body.email,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
        )
    ):
        old.revoked_at = now
    ensure_room(db, ctx.organization_id, "members")  # a pending invitation holds a seat, like a member

    token = secrets.token_urlsafe(32)
    inv = Invitation(
        organization_id=ctx.organization_id,
        email=body.email,
        role=base,
        custom_role_id=custom.id if custom else None,
        token_hash=_hash(token),
        invited_by=ctx.user.id,
        expires_at=now + timedelta(days=INVITE_DAYS),
    )
    db.add(inv)
    db.flush()
    log_activity(
        db, ctx, entity_type="invitation", entity_id=inv.id, action="invite.created",
        details={"role": custom.name if custom else body.role},
    )
    db.commit()
    link = f"{get_settings().frontend_url.rstrip('/')}/invite/{token}"
    return InviteCreated(**_out(db, inv).model_dump(), link=link)


@team_router.delete("/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invite(
    invite_id: uuid.UUID, ctx: AuthContext = Depends(require_permission("team.manage")), db: Session = Depends(get_db)
) -> None:
    inv = db.scalar(
        select(Invitation).where(Invitation.id == invite_id, Invitation.organization_id == ctx.organization_id)
    )
    if inv is None or inv.accepted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Invitation not found")
    if inv.role == "admin" and ctx.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the owner can cancel an admin invitation")
    if inv.custom_role_id:
        r = db.get(Role, inv.custom_role_id)
        if r is not None:
            rules.check_can_change_role(ctx, r)
    if inv.revoked_at is None:
        inv.revoked_at = datetime.now(timezone.utc)
        log_activity(db, ctx, entity_type="invitation", entity_id=inv.id, action="invite.revoked")
        db.commit()


def _usable(db: Session, token: str) -> Invitation:
    """The invitation behind a link, or the generic 404."""
    h = _hash(token)
    bind_invite_hash(db, h)
    inv = db.scalar(select(Invitation).where(Invitation.token_hash == h))
    now = datetime.now(timezone.utc)
    if inv is None or inv.accepted_at or inv.revoked_at or _aware(inv.expires_at) <= now:
        raise _NOT_FOUND
    return inv


def _refuse_if_suspended(db: Session, organization_id) -> None:
    org = db.get(Organization, organization_id)
    if org is None or org.status == "suspended":
        raise _NOT_FOUND  # a suspended company's links look like dead links


@public_router.get("/{token}", response_model=InviteInfo, dependencies=[Depends(rate_limit("invite_view", 30))])
def view_invite(token: str, db: Session = Depends(get_db)) -> InviteInfo:
    inv = _usable(db, token)
    bind_tenant(db, inv.organization_id)
    _refuse_if_suspended(db, inv.organization_id)
    org = db.get(Organization, inv.organization_id)
    return InviteInfo(
        organization_name=org.name, email=inv.email, role=inv.role, role_label=_label(db, inv),
        existing_account=db.scalar(select(Profile.id).where(Profile.email == inv.email)) is not None,
    )


@public_router.post(
    "/{token}/accept",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("invite_accept", 10))],
)
def accept_invite(token: str, body: InviteAccept, db: Session = Depends(get_db)) -> TokenResponse:
    inv = _usable(db, token)
    bind_tenant(db, inv.organization_id)  # from here on, only the inviting organization is visible
    _refuse_if_suspended(db, inv.organization_id)
    ensure_room(db, inv.organization_id, "members", adding=0)  # this invite already holds its seat
    if db.scalar(select(Profile).where(Profile.email == inv.email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists. Sign in instead.")
    user = Profile(email=inv.email, full_name=body.full_name, password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    role_id = inv.custom_role_id if inv.custom_role_id and db.get(Role, inv.custom_role_id) else None  # deleted role -> plain employee
    db.add(OrganizationMember(organization_id=inv.organization_id, profile_id=user.id, role=inv.role, custom_role_id=role_id))
    inv.accepted_at = datetime.now(timezone.utc)
    db.add(
        ActivityLog(
            organization_id=inv.organization_id,
            actor_id=user.id,
            entity_type="invitation",
            entity_id=inv.id,
            action="invite.accepted",
            details={"role": inv.role},
        )
    )
    try:
        db.commit()
    except IntegrityError:  # two people used the link at the same instant
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists. Sign in instead.")
    return TokenResponse(access_token=create_access_token(str(user.id), str(inv.organization_id), user.token_version))


@public_router.post("/{token}/join", response_model=LoginResponse, dependencies=[Depends(rate_limit("invite_join", 10))])
def join_with_existing_account(token: str, body: InviteJoin, db: Session = Depends(get_db)) -> LoginResponse:
    """Adds an existing account to the inviting company. Holding the link is not enough: it takes the account's
    own password (and two-factor code), exactly like signing in, so whoever sent the link cannot use it."""
    inv = _usable(db, token)
    bind_tenant(db, inv.organization_id)
    _refuse_if_suspended(db, inv.organization_id)
    ensure_room(db, inv.organization_id, "members", adding=0)
    user = db.scalar(select(Profile).where(Profile.email == inv.email))
    if user is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "There is no account for this email yet. Create one instead.")
    # 400, not 401: the browser treats 401 as "your session ended".
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Incorrect password")
    if user.totp_enabled:
        if not body.code:
            return LoginResponse(mfa_required=True)
        _throttle(user.id)
        if check_second_factor(db, user, body.code) is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That code is not right. Try the current one.")
    if db.scalar(select(OrganizationMember.id).where(OrganizationMember.organization_id == inv.organization_id, OrganizationMember.profile_id == user.id)):
        raise HTTPException(status.HTTP_409_CONFLICT, "You are already in this company. Sign in instead.")
    role_id = inv.custom_role_id if inv.custom_role_id and db.get(Role, inv.custom_role_id) else None
    db.add(OrganizationMember(organization_id=inv.organization_id, profile_id=user.id, role=inv.role, custom_role_id=role_id))
    inv.accepted_at = datetime.now(timezone.utc)
    db.add(
        ActivityLog(
            organization_id=inv.organization_id, actor_id=user.id, entity_type="invitation", entity_id=inv.id,
            action="invite.accepted", details={"role": inv.role},
        )
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "You are already in this company. Sign in instead.")
    return LoginResponse(access_token=create_access_token(str(user.id), str(inv.organization_id), user.token_version))