import uuid
from dataclasses import dataclass, field

from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.security import create_access_token, decode_access_claims, decode_support_token
from app.core.permissions import ROLE_LABELS, builtin, clean
from app.db.models import (
    ActivityLog,
    Organization,
    OrganizationMember,
    PlatformAuditLog,
    Profile,
    Role,
    SupportSession,
)
from app.db.session import get_db
from app.db.tenancy import bind_platform, bind_tenant, make_read_only

bearer_scheme = HTTPBearer(auto_error=False)

ROLE_RANK = {"employee": 0, "manager": 1, "admin": 2, "owner": 3}


@dataclass
class AuthContext:
    """Who is calling and which organization they act in.

    The organization always comes from the database membership row, never from
    anything the browser sends. That is what keeps tenants isolated.
    """

    user: Profile
    organization_id: uuid.UUID
    role: str  # the built-in role (rank); someone on a custom role is "employee" here
    permissions: frozenset[str] = frozenset()
    role_label: str = ""  # what to show people: "Manager", or the custom role's name
    custom_role_id: uuid.UUID | None = None
    lead_scope: str = "all"  # which leads this person can see: all | team | own (see services/access.py)
    _team_ids: list[uuid.UUID] | None = field(default=None, repr=False, compare=False)  # filled on first use
    support_session: SupportSession | None = None  # set when a platform operator is looking in, read-only

    def can(self, permission: str) -> bool:
        """The one question every permission check asks. The owner always holds everything."""
        return self.role == "owner" or permission in self.permissions


LEAD_SCOPES = ("own", "team", "all")  # narrowest first


def clean_scope(value: str | None) -> str:
    """Anything unknown becomes the narrowest scope (fail-closed)."""
    return value if value in LEAD_SCOPES else "own"


def effective_access(db: Session, membership: OrganizationMember) -> tuple[frozenset[str], str, str]:
    """(permissions, label, lead scope) for one membership. Must run after bind_tenant (roles are a tenant table).

    Owner, admin and manager always see every lead. A custom role carries its own scope; the built-in employee
    role uses the company's employee setting. A custom role whose row is missing grants nothing (fail-closed)."""
    if membership.role == "owner" or membership.custom_role_id is None:
        scope = "all"
        if membership.role == "employee":
            scope = clean_scope(db.scalar(select(Organization.employee_lead_scope).where(Organization.id == membership.organization_id)))
        return builtin(membership.role), ROLE_LABELS.get(membership.role, membership.role.title()), scope
    role = db.scalar(
        select(Role).where(Role.id == membership.custom_role_id, Role.organization_id == membership.organization_id)
    )
    if role is None:
        return frozenset(), ROLE_LABELS["employee"], "own"
    return clean(role.permissions or []), role.name, clean_scope(role.lead_scope)


def effective_permissions(db: Session, membership: OrganizationMember) -> tuple[frozenset[str], str]:
    perms, label, _ = effective_access(db, membership)
    return perms, label


def context_for(db: Session, user: Profile, membership: OrganizationMember) -> AuthContext:
    perms, label, scope = effective_access(db, membership)
    return AuthContext(
        user=user,
        organization_id=membership.organization_id,
        role=membership.role,
        permissions=perms,
        role_label=label,
        custom_role_id=membership.custom_role_id,
        lead_scope=scope,
    )


def _unauthorized() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        "Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


SAFE_METHODS = ("GET", "HEAD", "OPTIONS")
SUSPENDED_MESSAGE = "This company's account is suspended. Please contact Nexora support."


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)  # SQLite hands back naive datetimes


def _support_context(request: Request, db: Session, admin_id: str, session_id: str, version: int) -> AuthContext:
    """A platform operator's read-only view of one company. Checked on EVERY request, not only when it starts:
    the session must still be open and unexpired, and the operator must still be a platform admin with 2FA."""
    try:
        sid = uuid.UUID(session_id)
    except ValueError:
        raise _unauthorized()
    if db.get_bind().dialect.name == "postgresql":
        # The one narrow key that lets this request find its own support session (and log itself); see migration 0024.
        db.execute(text("SELECT set_config('app.support_session', :sid, true)"), {"sid": str(sid)})
    sess = db.get(SupportSession, sid)
    now = datetime.now(timezone.utc)
    if sess is None or str(sess.admin_id) != admin_id or sess.ended_at is not None or _aware(sess.expires_at) <= now:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This support session has ended", headers={"WWW-Authenticate": "Bearer"})
    admin = db.get(Profile, sess.admin_id)
    org = db.get(Organization, sess.organization_id)
    if admin is None or org is None or not admin.is_platform_admin or not admin.totp_enabled or admin.token_version != version:
        raise _unauthorized()
    if request.method not in SAFE_METHODS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "A support view is read-only")
    # Record the request in the platform audit log (and commit it) BEFORE the session turns read-only.
    # Paths only, never query strings or bodies, so the log itself holds no customer data.
    db.add(
        PlatformAuditLog(
            actor_id=admin.id, actor_email=admin.email, organization_id=org.id, organization_name=org.name,
            session_id=sess.id, action="support.request", details={"method": request.method, "path": request.url.path},
        )
    )
    db.commit()
    bind_tenant(db, org.id)
    make_read_only(db)
    return AuthContext(
        user=admin,
        organization_id=org.id,
        role="admin",  # can look at everything an admin can; every write is refused (see tenancy.make_read_only)
        permissions=builtin("admin"),
        role_label="Support (read-only)",
        lead_scope="all",
        support_session=sess,
    )


def default_membership(db: Session, user_id: uuid.UUID) -> OrganizationMember | None:
    """Where someone lands when they sign in: their longest-standing company that is not suspended."""
    rows = db.execute(
        select(OrganizationMember, Organization.status)
        .join(Organization, Organization.id == OrganizationMember.organization_id)
        .where(OrganizationMember.profile_id == user_id)
        .order_by(OrganizationMember.created_at, OrganizationMember.id)
    ).all()
    for membership, state in rows:
        if state != "suspended":
            return membership
    return rows[0][0] if rows else None


def issue_token(db: Session, user_id: uuid.UUID) -> str:
    """A login token for a fresh sign-in. It names the company, so that losing access to it signs the person
    out instead of quietly moving them into another company in the middle of their work."""
    m = default_membership(db, user_id)
    version = db.scalar(select(Profile.token_version).where(Profile.id == user_id)) or 0
    return create_access_token(str(user_id), str(m.organization_id) if m else None, version)


def _resolve_context(request: Request, creds: HTTPAuthorizationCredentials | None, db: Session, allow_suspended: bool) -> AuthContext:
    if creds is None:
        raise _unauthorized()
    support = decode_support_token(creds.credentials)
    if support is not None:
        return _support_context(request, db, *support)
    claims = decode_access_claims(creds.credentials)
    if claims is None:
        raise _unauthorized()
    try:
        user_id = uuid.UUID(claims[0])
        chosen = uuid.UUID(claims[1]) if claims[1] else None
    except ValueError:
        raise _unauthorized()

    user = db.get(Profile, user_id)
    if user is None or user.token_version != claims[2]:  # signed out everywhere, or the password changed
        raise _unauthorized()

    if chosen is None:  # a token from before company switching
        membership = default_membership(db, user.id)
        if membership is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "No organization membership")
    else:
        # The membership row is what grants access; the token only says which one was picked.
        membership = db.scalar(
            select(OrganizationMember).where(OrganizationMember.profile_id == user.id, OrganizationMember.organization_id == chosen)
        )
        if membership is None:
            raise _unauthorized()
    bind_tenant(db, membership.organization_id)
    if not allow_suspended:
        org = db.get(Organization, membership.organization_id)
        if org is not None and org.status == "suspended":
            raise HTTPException(status.HTTP_403_FORBIDDEN, SUSPENDED_MESSAGE)
    return context_for(db, user, membership)


def get_auth_context(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> AuthContext:
    return _resolve_context(request, creds, db, allow_suspended=False)


def get_auth_context_allow_suspended(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> AuthContext:
    """Only for "who am I": a suspended company's people can still sign in and be told WHY nothing works."""
    return _resolve_context(request, creds, db, allow_suspended=True)


@dataclass
class PlatformContext:
    user: Profile


def get_platform_admin(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> PlatformContext:
    """The platform console's only way in. A normal login token (support tokens are refused here), an account that
    was promoted from the command line, and two-factor switched on. Everyone else gets 404, as if it didn't exist."""
    if creds is None:
        raise _unauthorized()
    claims = decode_access_claims(creds.credentials)
    if claims is None:
        raise _unauthorized()
    try:
        user = db.get(Profile, uuid.UUID(claims[0]))
    except ValueError:
        raise _unauthorized()
    if user is None or user.token_version != claims[2]:
        raise _unauthorized()
    if not user.is_platform_admin:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    if not user.totp_enabled:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Turn on two-factor sign-in (Settings → Security) before using the platform console")
    bind_platform(db)
    return PlatformContext(user=user)


def require_role(minimum: str):
    """Dependency factory: `Depends(require_role("manager"))` allows manager, admin, owner."""

    def checker(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
        if ROLE_RANK[ctx.role] < ROLE_RANK[minimum]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have permission to do that")
        return ctx

    return checker


def require_permission(permission: str):
    """Dependency factory: `Depends(require_permission("leads.delete"))`. Checked in the backend on every call."""

    def checker(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
        if not ctx.can(permission):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have permission to do that")
        return ctx

    return checker


def log_activity(
    db: Session,
    ctx: AuthContext,
    *,
    entity_type: str,
    action: str,
    entity_id: uuid.UUID | None = None,
    details: dict | None = None,
) -> None:
    db.add(
        ActivityLog(
            organization_id=ctx.organization_id,
            actor_id=ctx.user.id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            details=details,
        )
    )