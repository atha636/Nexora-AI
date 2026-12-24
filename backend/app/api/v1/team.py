from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_permission
from app.core.security import hash_password
from app.db.models import BackupCode, Lead, OrganizationMember, Profile, Role, TeamMember
from app.db.session import get_db
from app.schemas.account import RoleUpdate
from app.schemas.auth import TeamMemberCreate, TeamMemberOut
from app.core.permissions import ALL, ROLE_LABELS, builtin, clean
from app.services import roles as rules
from app.services.plans import ensure_room
import uuid

router = APIRouter(prefix="/team", tags=["team"])


def _label(member_role: str, custom: Role | None) -> str:
    return custom.name if custom else ROLE_LABELS.get(member_role, member_role.title())


def _out(user: Profile, role: str, custom: Role | None) -> TeamMemberOut:
    return TeamMemberOut(
        id=user.id, email=user.email, full_name=user.full_name, role=role,
        role_label=_label(role, custom), custom_role_id=custom.id if custom else None,
    )


def _resolve_assignment(
    db: Session, ctx: AuthContext, role: str | None, custom_role_id: uuid.UUID | None
) -> tuple[str, Role | None]:
    return rules.resolve_assignment(db, ctx, role, custom_role_id)


@router.get("", response_model=list[TeamMemberOut])
def list_team(
    ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> list[TeamMemberOut]:
    rows = db.execute(
        select(Profile, OrganizationMember.role, Role)
        .join(OrganizationMember, OrganizationMember.profile_id == Profile.id)
        .join(Role, Role.id == OrganizationMember.custom_role_id, isouter=True)
        .where(OrganizationMember.organization_id == ctx.organization_id)
        .order_by(Profile.full_name)
    ).all()
    return [_out(p, role, custom) for p, role, custom in rows]


@router.post("", response_model=TeamMemberOut, status_code=status.HTTP_201_CREATED)
def add_member(
    body: TeamMemberCreate,
    ctx: AuthContext = Depends(require_permission("team.manage")),
    db: Session = Depends(get_db),
) -> TeamMemberOut:
    """Admins and owners add teammates with a temporary password (email invites come later)."""
    if db.scalar(select(Profile).where(Profile.email == body.email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists. Send them an invitation link instead.")
    base, custom = _resolve_assignment(db, ctx, body.role, body.custom_role_id)
    ensure_room(db, ctx.organization_id, "members")  # the company's plan limit
    user = Profile(
        email=body.email,
        full_name=body.full_name,
        password_hash=hash_password(body.password),
    )
    db.add(user)
    db.flush()
    db.add(
        OrganizationMember(
            organization_id=ctx.organization_id, profile_id=user.id, role=base, custom_role_id=custom.id if custom else None
        )
    )
    log_activity(
        db,
        ctx,
        entity_type="member",
        entity_id=user.id,
        action="member.added",
        details={"role": _label(base, custom)},
    )
    db.commit()
    return _out(user, base, custom)


def _target(db: Session, ctx: AuthContext, profile_id: uuid.UUID) -> OrganizationMember:
    """The membership being changed. Other organizations' people look like they don't exist (404).

    Rules: nobody edits themselves or the owner, and only the owner may change an admin.
    """
    m = db.scalar(
        select(OrganizationMember).where(
            OrganizationMember.organization_id == ctx.organization_id,
            OrganizationMember.profile_id == profile_id,
        )
    )
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team member not found")
    if m.profile_id == ctx.user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't change your own access")
    if m.role == "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The owner's access can't be changed")
    if m.role == "admin" and ctx.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the owner can change an admin")
    rules.check_can_change_member(db, ctx, m)  # nobody changes someone with more access than their own
    return m


@router.patch("/{profile_id}", response_model=TeamMemberOut)
def change_role(
    profile_id: uuid.UUID,
    body: RoleUpdate,
    ctx: AuthContext = Depends(require_permission("team.manage")),
    db: Session = Depends(get_db),
) -> TeamMemberOut:
    m = _target(db, ctx, profile_id)
    base, custom = _resolve_assignment(db, ctx, body.role, body.custom_role_id)
    before = (db.get(Role, m.custom_role_id).name if m.custom_role_id and db.get(Role, m.custom_role_id) else ROLE_LABELS.get(m.role, m.role))
    m.role = base
    m.custom_role_id = custom.id if custom else None
    log_activity(
        db, ctx, entity_type="member", entity_id=profile_id, action="member.role_changed",
        details={"from": before, "to": _label(base, custom)},
    )
    db.commit()
    return _out(db.get(Profile, profile_id), base, custom)


@router.delete("/{profile_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(
    profile_id: uuid.UUID,
    ctx: AuthContext = Depends(require_permission("team.manage")),
    db: Session = Depends(get_db),
) -> None:
    """Takes the person out of the organization. Their leads become unassigned; history is kept."""
    m = _target(db, ctx, profile_id)
    db.execute(
        update(Lead)
        .where(Lead.organization_id == ctx.organization_id, Lead.assigned_to == profile_id)
        .values(assigned_to=None)
    )
    db.execute(delete(TeamMember).where(TeamMember.organization_id == ctx.organization_id, TeamMember.profile_id == profile_id))
    db.delete(m)
    log_activity(db, ctx, entity_type="member", entity_id=profile_id, action="member.removed")
    db.commit()


@router.post("/{profile_id}/reset-2fa", status_code=status.HTTP_204_NO_CONTENT)
def reset_two_factor(
    profile_id: uuid.UUID,
    ctx: AuthContext = Depends(require_permission("team.manage")),
    db: Session = Depends(get_db),
) -> None:
    """For someone who lost their phone AND their backup codes: turns their two-factor off so they can sign in
    with their password and set it up again. Same rules as changing a role: not yourself, not the owner,
    and only the owner may do it to an admin."""
    _target(db, ctx, profile_id)
    # Two-factor protects the whole account, so one company may not switch it off for a person others share.
    if db.scalar(
        select(OrganizationMember.id).where(
            OrganizationMember.profile_id == profile_id, OrganizationMember.organization_id != ctx.organization_id
        )
    ):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This person also belongs to another company, so only they can change their two-factor. Ask them to use a backup code.",
        )
    user = db.get(Profile, profile_id)
    user.totp_enabled = False
    user.totp_secret_enc = None
    user.totp_last_step = None
    db.execute(delete(BackupCode).where(BackupCode.profile_id == profile_id))
    log_activity(db, ctx, entity_type="member", entity_id=profile_id, action="member.2fa_reset")
    db.commit()