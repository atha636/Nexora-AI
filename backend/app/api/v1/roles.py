"""Roles and permissions: see what each role can do, and make custom roles for your company.

Everything is enforced here in the backend (the screen only mirrors it): needs the roles.manage permission,
only grants permissions the caller holds, only the owner grants the powerful ones, and a role that people are
using can't be deleted out from under them.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, clean_scope, get_auth_context, log_activity, require_permission
from app.core.permissions import BUILTIN_ROLES, CATALOG, ROLE_LABELS, ROLE_SUMMARY, builtin, clean
from app.db.models import Organization, Role
from app.db.session import get_db
from app.schemas.role import (
    BuiltinRoleOut,
    CustomRoleCreate,
    CustomRoleOut,
    CustomRoleUpdate,
    PermissionOut,
    RoleOverview,
)
from app.schemas.team import ScopeBody
from app.services import roles as rules

router = APIRouter(prefix="/roles", tags=["roles"])


def _out(r: Role, members: int) -> CustomRoleOut:
    return CustomRoleOut(
        id=r.id,
        name=r.name,
        description=r.description,
        permissions=sorted(clean(r.permissions or [])),
        lead_scope=clean_scope(r.lead_scope),
        members=members,
        created_at=r.created_at,
    )


@router.get("", response_model=RoleOverview)
def overview(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> RoleOverview:
    """Built-in roles, custom roles and the permission list. For people who manage people or roles."""
    if not (ctx.can("roles.manage") or ctx.can("team.manage")):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have permission to do that")
    by_builtin, by_custom = rules.member_counts(db, ctx.organization_id)
    custom = db.scalars(select(Role).where(Role.organization_id == ctx.organization_id).order_by(Role.name)).all()
    return RoleOverview(
        builtin=[
            BuiltinRoleOut(
                key=k,
                label=ROLE_LABELS[k],
                summary=ROLE_SUMMARY[k],
                permissions=sorted(builtin(k)),
                members=by_builtin.get(k, 0),
            )
            for k in BUILTIN_ROLES
        ],
        custom=[_out(r, by_custom.get(r.id, 0)) for r in custom],
        catalog=[PermissionOut(key=p.key, label=p.label, description=p.description, group=p.group, sensitive=p.sensitive) for p in CATALOG],
        you_can_grant_sensitive=ctx.role == "owner",
        employee_lead_scope=clean_scope(db.scalar(select(Organization.employee_lead_scope).where(Organization.id == ctx.organization_id))),
        your_lead_scope=ctx.lead_scope,
    )


@router.put("/employee-scope")
def set_employee_scope(
    body: ScopeBody, ctx: AuthContext = Depends(require_permission("roles.manage")), db: Session = Depends(get_db)
) -> dict:
    """Which leads the built-in Employee role can see: all, their team's, or only their own."""
    rules.check_scope_not_wider(ctx, body.scope)
    org = db.get(Organization, ctx.organization_id)
    before = org.employee_lead_scope
    org.employee_lead_scope = body.scope
    log_activity(db, ctx, entity_type="role", action="role.lead_scope_changed", details={"role": "employee", "from": before, "to": body.scope})
    db.commit()
    return {"employee_lead_scope": body.scope}


@router.post("", response_model=CustomRoleOut, status_code=status.HTTP_201_CREATED)
def create_role(
    body: CustomRoleCreate, ctx: AuthContext = Depends(require_permission("roles.manage")), db: Session = Depends(get_db)
) -> CustomRoleOut:
    perms = rules.validate_keys(body.permissions)
    rules.check_can_grant(ctx, perms)
    rules.check_scope_not_wider(ctx, body.lead_scope)
    existing = db.scalars(select(Role).where(Role.organization_id == ctx.organization_id)).all()
    if len(existing) >= rules.MAX_CUSTOM_ROLES:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A company can have up to {rules.MAX_CUSTOM_ROLES} custom roles")
    if any(r.name.lower() == body.name.lower() for r in existing) or body.name.lower() in (
        *BUILTIN_ROLES,
        *(v.lower() for v in ROLE_LABELS.values()),
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "A role with this name already exists")
    role = Role(
        organization_id=ctx.organization_id,
        name=body.name,
        description=(body.description or "").strip() or None,
        permissions=sorted(perms),
        lead_scope=body.lead_scope,
        created_by=ctx.user.id,
    )
    db.add(role)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A role with this name already exists")
    log_activity(
        db, ctx, entity_type="role", entity_id=role.id, action="role.created", details={"name": role.name, "permissions": len(perms)}
    )
    db.commit()
    return _out(role, 0)


@router.patch("/{role_id}", response_model=CustomRoleOut)
def update_role(
    role_id: uuid.UUID,
    body: CustomRoleUpdate,
    ctx: AuthContext = Depends(require_permission("roles.manage")),
    db: Session = Depends(get_db),
) -> CustomRoleOut:
    role = rules.get_role(db, ctx, role_id)
    rules.check_can_change_role(ctx, role)  # judged on what the role can do now ...
    changed: dict = {}
    if body.name is not None and body.name != role.name:
        others = db.scalars(select(Role).where(Role.organization_id == ctx.organization_id, Role.id != role.id)).all()
        if any(r.name.lower() == body.name.lower() for r in others) or body.name.lower() in (
            *BUILTIN_ROLES,
            *(v.lower() for v in ROLE_LABELS.values()),
        ):
            raise HTTPException(status.HTTP_409_CONFLICT, "A role with this name already exists")
        role.name = body.name
        changed["name"] = True
    if "description" in body.model_fields_set:
        role.description = (body.description or "").strip() or None
        changed["description"] = True
    if body.permissions is not None:
        perms = rules.validate_keys(body.permissions)
        rules.check_can_grant(ctx, perms)  # ... and on what it would be able to do after
        before = clean(role.permissions or [])
        role.permissions = sorted(perms)
        changed["added"] = sorted(perms - before)
        changed["removed"] = sorted(before - perms)
    if body.lead_scope is not None and body.lead_scope != role.lead_scope:
        rules.check_scope_not_wider(ctx, body.lead_scope)
        changed["lead_scope"] = [role.lead_scope, body.lead_scope]
        role.lead_scope = body.lead_scope
    log_activity(db, ctx, entity_type="role", entity_id=role.id, action="role.updated", details={"name": role.name, **changed})
    db.commit()
    _, by_custom = rules.member_counts(db, ctx.organization_id)
    return _out(role, by_custom.get(role.id, 0))


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_role(
    role_id: uuid.UUID, ctx: AuthContext = Depends(require_permission("roles.manage")), db: Session = Depends(get_db)
) -> Response:
    role = rules.get_role(db, ctx, role_id)
    rules.check_can_change_role(ctx, role)
    _, by_custom = rules.member_counts(db, ctx.organization_id)
    n = by_custom.get(role.id, 0)
    if n:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"{n} {'person has' if n == 1 else 'people have'} this role. Give them another role first.",
        )
    log_activity(db, ctx, entity_type="role", entity_id=role.id, action="role.deleted", details={"name": role.name})
    db.delete(role)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)