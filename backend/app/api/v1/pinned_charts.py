"""Charts pinned to the dashboard. The stored thing is the validated analytics question; the numbers are computed
each time through the same safe engine the AI uses, in the caller's own organization."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.analyst.engine import run_query
from app.analyst.spec import AnalyticsError, AnalyticsQuery, validate_for_metric
from app.api.deps import AuthContext, get_auth_context, log_activity
from app.db.models import PinnedChart, Profile
from app.db.session import get_db
from app.schemas.pinned_chart import PinCreate, PinList, PinOut, PinUpdate
from app.services.task_reminders import aware

router = APIRouter(prefix="/pinned-charts", tags=["pinned-charts"])

MAX_PINS_PER_PERSON = 12


def _is_manager(ctx: AuthContext) -> bool:
    return ctx.can("team.view_work")


def _out(db: Session, ctx: AuthContext, p: PinnedChart, *, with_result: bool) -> PinOut:
    owner = db.get(Profile, p.owner_id)
    result, error = None, None
    if with_result:
        try:
            result = run_query(db, ctx.organization_id, AnalyticsQuery.model_validate(p.query))
        except AnalyticsError as e:
            error = str(e)
        except ValueError:
            error = "This chart's settings are no longer valid. Unpin it and pin it again."
    return PinOut(
        id=p.id, title=p.title, shared=p.shared, mine=p.owner_id == ctx.user.id, owner_name=owner.full_name if owner else None,
        query=p.query, result=result, error=error, created_at=aware(p.created_at),
    )


def _get(db: Session, ctx: AuthContext, pin_id: uuid.UUID) -> PinnedChart:
    p = db.scalar(select(PinnedChart).where(PinnedChart.id == pin_id, PinnedChart.organization_id == ctx.organization_id))
    # Someone else's private chart is a 404, so its existence is not revealed.
    if p is None or not (p.shared or p.owner_id == ctx.user.id or _is_manager(ctx)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Chart not found")
    return p


@router.get("", response_model=PinList)
def list_pins(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> PinList:
    rows = db.scalars(
        select(PinnedChart)
        .where(PinnedChart.organization_id == ctx.organization_id, or_(PinnedChart.owner_id == ctx.user.id, PinnedChart.shared.is_(True)))
        .order_by(PinnedChart.created_at.asc())
        .limit(MAX_PINS_PER_PERSON * 3)
    ).all()
    return PinList(items=[_out(db, ctx, p, with_result=True) for p in rows])


@router.post("", response_model=PinOut, status_code=status.HTTP_201_CREATED)
def pin_chart(body: PinCreate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> PinOut:
    if body.shared and not _is_manager(ctx):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only managers can share a chart with the team")
    try:
        validate_for_metric(body.query)  # reject combinations that make no sense before saving them
    except AnalyticsError as e:
        raise HTTPException(422, str(e)) from None
    mine = db.scalar(select(func.count()).select_from(PinnedChart).where(
        PinnedChart.organization_id == ctx.organization_id, PinnedChart.owner_id == ctx.user.id)) or 0
    if mine >= MAX_PINS_PER_PERSON:
        raise HTTPException(422, f"You can pin up to {MAX_PINS_PER_PERSON} charts. Unpin one first.")
    p = PinnedChart(
        organization_id=ctx.organization_id, owner_id=ctx.user.id, title=body.title,
        query=body.query.model_dump(mode="json", exclude_none=True), shared=body.shared,
    )
    db.add(p)
    db.flush()
    log_activity(db, ctx, entity_type="pinned_chart", entity_id=p.id, action="chart.pinned", details={"title": p.title})
    db.commit()
    return _out(db, ctx, p, with_result=True)


@router.patch("/{pin_id}", response_model=PinOut)
def update_pin(pin_id: uuid.UUID, body: PinUpdate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> PinOut:
    p = _get(db, ctx, pin_id)
    if p.owner_id != ctx.user.id and not _is_manager(ctx):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change your own charts")
    sent = body.model_fields_set
    if "title" in sent and body.title:
        p.title = body.title
    if "shared" in sent and body.shared is not None:
        if body.shared and not _is_manager(ctx):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only managers can share a chart with the team")
        p.shared = body.shared
    db.commit()
    return _out(db, ctx, p, with_result=True)


@router.delete("/{pin_id}", status_code=status.HTTP_204_NO_CONTENT)
def unpin(pin_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    p = _get(db, ctx, pin_id)
    if p.owner_id != ctx.user.id and not _is_manager(ctx):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only unpin your own charts")
    db.delete(p)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)