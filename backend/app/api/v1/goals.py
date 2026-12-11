"""Monthly sales goals. Everyone in the organization can see progress; managers set and change the targets."""

import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_permission
from app.db.models import OrganizationMember, SalesGoal
from app.db.session import get_db
from app.schemas.goal import GoalCreate, GoalOut, GoalUpdate
from app.services import goals as svc

router = APIRouter(prefix="/goals", tags=["goals"])

MAX_GOALS_PER_MONTH = 100


def _one(db: Session, ctx: AuthContext, goal: SalesGoal) -> GoalOut:
    return next(g for g in svc.goals_for_month(db, ctx.organization_id, goal.month, can_edit=True) if g.id == goal.id)


def _get(db: Session, ctx: AuthContext, goal_id: uuid.UUID) -> SalesGoal:
    g = db.scalar(select(SalesGoal).where(SalesGoal.id == goal_id, SalesGoal.organization_id == ctx.organization_id))
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")
    return g


@router.get("", response_model=list[GoalOut])
def list_goals(
    month: str | None = Query(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db),
) -> list[GoalOut]:
    return svc.goals_for_month(db, ctx.organization_id, month or svc.current_month(), can_edit=ctx.can("goals.manage"))


@router.post("", response_model=GoalOut, status_code=status.HTTP_201_CREATED)
def create_goal(body: GoalCreate, ctx: AuthContext = Depends(require_permission("goals.manage")), db: Session = Depends(get_db)) -> GoalOut:
    if (reason := svc.can_set_for(body.month)) is not None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, reason)
    if body.salesperson_id is not None:
        member = db.scalar(
            select(OrganizationMember.id).where(OrganizationMember.profile_id == body.salesperson_id, OrganizationMember.organization_id == ctx.organization_id)
        )
        if member is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That person is not in your organization")
    count = db.query(SalesGoal).filter(SalesGoal.organization_id == ctx.organization_id, SalesGoal.month == body.month).count()
    if count >= MAX_GOALS_PER_MONTH:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That month already has the maximum number of goals.")
    duplicate = db.scalar(
        select(SalesGoal.id).where(
            SalesGoal.organization_id == ctx.organization_id, SalesGoal.month == body.month, SalesGoal.metric == body.metric,
            SalesGoal.salesperson_id.is_(None) if body.salesperson_id is None else SalesGoal.salesperson_id == body.salesperson_id,
        )
    )
    if duplicate is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "There is already a goal for that month, measure and person. Edit it instead.")
    goal = SalesGoal(
        organization_id=ctx.organization_id, month=body.month, metric=body.metric,
        target=Decimal(str(round(body.target, 2))), salesperson_id=body.salesperson_id, created_by=ctx.user.id,
    )
    db.add(goal)
    try:
        db.flush()
    except IntegrityError:  # two people saving the same goal at once
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "There is already a goal for that month, measure and person. Edit it instead.")
    log_activity(db, ctx, entity_type="goal", entity_id=goal.id, action="goal.set", details={"month": body.month})
    out = _one(db, ctx, goal)
    db.commit()
    return out


@router.patch("/{goal_id}", response_model=GoalOut)
def update_goal(goal_id: uuid.UUID, body: GoalUpdate, ctx: AuthContext = Depends(require_permission("goals.manage")), db: Session = Depends(get_db)) -> GoalOut:
    goal = _get(db, ctx, goal_id)
    if (reason := svc.can_set_for(goal.month)) is not None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Goals for past months are final.")
    goal.target = Decimal(str(round(body.target, 2)))
    goal.achieved_notified_at = None  # a new target can be reached (and announced) again
    log_activity(db, ctx, entity_type="goal", entity_id=goal.id, action="goal.changed", details={"month": goal.month})
    db.flush()
    out = _one(db, ctx, goal)
    db.commit()
    return out


@router.delete("/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(goal_id: uuid.UUID, ctx: AuthContext = Depends(require_permission("goals.manage")), db: Session = Depends(get_db)) -> Response:
    goal = _get(db, ctx, goal_id)
    log_activity(db, ctx, entity_type="goal", entity_id=goal.id, action="goal.removed", details={"month": goal.month})
    db.delete(goal)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)