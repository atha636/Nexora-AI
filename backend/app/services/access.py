"""Which leads can this person see? One place answers it, so no route can forget.

Scopes: "all" (every lead in the company), "team" (my leads + leads filed under a team I'm in) and "own"
(only leads assigned to me). Managers, admins and the owner always have "all"; the built-in employee role follows a
company setting; a custom role carries its own. Anything unclear falls back to "own" (fail-closed).

Other people's leads look exactly like missing ones (404), the same as another company's leads.
Company-wide numbers (dashboard totals, charts, the AI analyst) are aggregates and stay company-wide on purpose.
"""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import LEAD_SCOPES, AuthContext
from app.db.models import ActivityLog, Lead, TeamMember


def scope_rank(scope: str) -> int:
    return LEAD_SCOPES.index(scope) if scope in LEAD_SCOPES else 0


def my_team_ids(db: Session, ctx: AuthContext) -> list[uuid.UUID]:
    if ctx._team_ids is None:
        ctx._team_ids = list(
            db.scalars(
                select(TeamMember.team_id).where(
                    TeamMember.organization_id == ctx.organization_id, TeamMember.profile_id == ctx.user.id
                )
            )
        )
    return ctx._team_ids


def lead_conditions(db: Session, ctx: AuthContext) -> list:
    """SQL conditions to AND into any query on leads. Empty means "no extra limit"."""
    if ctx.lead_scope == "all":
        return []
    mine = Lead.assigned_to == ctx.user.id
    if ctx.lead_scope == "team":
        ids = my_team_ids(db, ctx)
        return [or_(mine, Lead.team_id.in_(ids))] if ids else [mine]
    return [mine]


def visible_lead(db: Session, ctx: AuthContext, lead_id: uuid.UUID) -> Lead | None:
    return db.scalar(
        select(Lead).where(Lead.id == lead_id, Lead.organization_id == ctx.organization_id, *lead_conditions(db, ctx))
    )


def get_visible_lead(db: Session, ctx: AuthContext, lead_id: uuid.UUID) -> Lead:
    lead = visible_lead(db, ctx, lead_id)
    if lead is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
    return lead


def visible_lead_ids(db: Session, ctx: AuthContext, ids: list[uuid.UUID]) -> list[uuid.UUID]:
    """Of these ids, the ones this person may see (used by bulk actions)."""
    return list(
        db.scalars(
            select(Lead.id).where(Lead.id.in_(ids), Lead.organization_id == ctx.organization_id, *lead_conditions(db, ctx))
        )
    )


def activity_conditions(db: Session, ctx: AuthContext) -> list:
    """For feeds of "what happened": hide events about leads this person can't see. Other events stay."""
    if ctx.lead_scope == "all":
        return []
    visible = select(Lead.id).where(Lead.organization_id == ctx.organization_id, *lead_conditions(db, ctx))
    return [or_(ActivityLog.entity_type != "lead", ActivityLog.entity_id.is_(None), ActivityLog.entity_id.in_(visible))]