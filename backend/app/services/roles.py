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

from app.api.deps import AuthContext, effective_permissions
from app.core.permissions import ALL, SENSITIVE, clean
from app.db.models import OrganizationMember, Role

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
    perms, _ = effective_permissions(db, member)
    held = ALL if ctx.role == "owner" else ctx.permissions
    if not perms <= held:
        raise forbidden("You can't change someone with more access than you")