"""Rules for who may hand out which permissions. The single place that stops privilege escalation.

1. You can only give what you hold (a manager-level person can't create a role that deletes if they can't delete).
2. Sensitive permissions (people, roles, company settings, audit export) can only be given by the owner.
3. You can't change a person or a role that is more powerful than you.
Built-in role limits (only the owner makes or changes admins) stay in the team routes.
"""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, clean_scope, effective_access
from app.core.permissions import ALL, SENSITIVE, builtin, clean
from app.db.models import Organization, OrganizationMember, Role
from app.services.access import scope_rank

MAX_CUSTOM_ROLES = 20


def forbidden(msg: str) -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, msg)


def validate_keys(keys: list[str]) -> frozenset[str]:
    unknown = sorted(set(keys) - ALL)
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown permission: {unknown[0]}")
    return frozenset(keys)


def check_can_grant(ctx: AuthContext, perms: frozenset[str]) -> None:
    held = ALL if ctx.role == "owner" else ctx.permissions
    if (perms & SENSITIVE) and ctx.role != "owner":
        raise forbidden("Only the owner can give permissions that manage people, roles, settings or the audit log")
    if not perms <= held:
        raise forbidden("You can't give permissions you don't have yourself")


def check_can_change_role(ctx: AuthContext, role: Role) -> None:
    perms = clean(role.permissions or [])
    if (perms & SENSITIVE) and ctx.role != "owner":
        raise forbidden("Only the owner can change a role that has those powerful permissions")
    held = ALL if ctx.role == "owner" else ctx.permissions
    if not perms <= held:
        raise forbidden("You can't change a role that is more powerful than yours")
    check_scope_not_wider(ctx, role.lead_scope)


def get_role(db: Session, ctx: AuthContext, role_id: uuid.UUID) -> Role:
    role = db.scalar(select(Role).where(Role.id == role_id, Role.organization_id == ctx.organization_id))
    if role is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Role not found")
    return role


def member_counts(db: Session, organization_id: uuid.UUID) -> tuple[dict[str, int], dict[uuid.UUID, int]]:
    """(people per built-in role among those without a custom role, people per custom role)."""
    rows = db.execute(
        select(OrganizationMember.role, OrganizationMember.custom_role_id, func.count())
        .where(OrganizationMember.organization_id == organization_id)
        .group_by(OrganizationMember.role, OrganizationMember.custom_role_id)
    ).all()
    builtin: dict[str, int] = {}
    custom: dict[uuid.UUID, int] = {}
    for role, rid, n in rows:
        if rid is None:
            builtin[role] = builtin.get(role, 0) + n
        else:
            custom[rid] = custom.get(rid, 0) + n
    return builtin, custom


def check_can_change_member(db: Session, ctx: AuthContext, member: OrganizationMember) -> None:
    """You can't change someone who holds permissions you don't."""
    perms, _, scope = effective_access(db, member)
    held = ALL if ctx.role == "owner" else ctx.permissions
    if not perms <= held or scope_rank(scope) > scope_rank(ctx.lead_scope):
        raise forbidden("You can't change someone with more access than you")


def check_scope_not_wider(ctx: AuthContext, scope: str) -> None:
    """You can't give (or change) a lead view that is wider than your own. Seeing less is always fine."""
    if scope_rank(clean_scope(scope)) > scope_rank(ctx.lead_scope):
        raise forbidden("You can't give someone wider lead access than you have yourself")


def assignment_scope(db: Session, ctx: AuthContext, base: str, custom: Role | None) -> str:
    """The lead view someone would get from this role assignment."""
    if custom is not None:
        return clean_scope(custom.lead_scope)
    if base == "employee":
        return clean_scope(db.scalar(select(Organization.employee_lead_scope).where(Organization.id == ctx.organization_id)))
    return "all"


def resolve_assignment(
    db: Session, ctx: AuthContext, role: str | None, custom_role_id: uuid.UUID | None
) -> tuple[str, Role | None]:
    """(built-in role to store, custom role or None) for a new person or an invite, after every escalation rule.

    Shared by "add a member", "change a member's role" and "invite by link", so none of them can be a side door."""
    held = ALL if ctx.role == "owner" else ctx.permissions
    if custom_role_id is not None:
        custom = get_role(db, ctx, custom_role_id)
        check_can_grant(ctx, clean(custom.permissions or []))
        check_scope_not_wider(ctx, assignment_scope(db, ctx, "employee", custom))
        return "employee", custom
    if role == "admin" and ctx.role != "owner":
        raise forbidden("Only the owner can make someone an admin")
    base = role or "employee"
    if not builtin(base) <= held:
        raise forbidden("You can't give someone more access than you have")
    check_scope_not_wider(ctx, assignment_scope(db, ctx, base, None))
    return base, None