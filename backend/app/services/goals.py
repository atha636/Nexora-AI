"""Monthly sales goals: progress is always computed from the sales table, never stored, so it cannot drift."""

import calendar
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Profile, Sale, SalesGoal, utcnow
from app.schemas.goal import GoalOut
from app.services.notify import members_with_role, notify
from app.services.task_reminders import aware

ON_TRACK_SHARE = 0.9  # within 10% of the pace line still counts as on track
MIN_ELAPSED_FOR_PROJECTION = 0.1


def month_bounds(month: str) -> tuple[datetime, datetime]:
    y, m = (int(p) for p in month.split("-"))
    start = datetime(y, m, 1, tzinfo=timezone.utc)
    end = datetime(y + (m == 12), 1 if m == 12 else m + 1, 1, tzinfo=timezone.utc)
    return start, end


def current_month(now: datetime | None = None) -> str:
    now = now or utcnow()
    return f"{now.year}-{now.month:02d}"


def shift_month(month: str, delta: int) -> str:
    y, m = (int(p) for p in month.split("-"))
    idx = y * 12 + (m - 1) + delta
    return f"{idx // 12}-{idx % 12 + 1:02d}"


def totals(db: Session, org_id: uuid.UUID, month: str) -> tuple[dict, dict]:
    """(revenue, deals) per salesperson for the month. The key None holds sales nobody is credited with."""
    start, end = month_bounds(month)
    rows = db.execute(
        select(Sale.salesperson_id, func.coalesce(func.sum(Sale.amount), 0), func.count())
        .where(Sale.organization_id == org_id, Sale.sold_at >= start, Sale.sold_at < end)
        .group_by(Sale.salesperson_id)
    ).all()
    revenue: dict = defaultdict(float)
    deals: dict = defaultdict(int)
    for pid, amount, n in rows:
        revenue[pid] += float(amount)
        deals[pid] += n
    return revenue, deals


def _actual(goal: SalesGoal, revenue: dict, deals: dict) -> float:
    source = revenue if goal.metric == "revenue" else deals
    if goal.salesperson_id is None:
        return float(sum(source.values()))
    return float(source.get(goal.salesperson_id, 0))


def progress(goal: SalesGoal, actual: float, name: str | None, *, can_edit: bool, now: datetime | None = None) -> GoalOut:
    now = now or utcnow()
    target = float(goal.target)
    start, end = month_bounds(goal.month)
    pct = round(actual * 100 / target, 1)
    expected = projected = days_left = None
    if now < start:
        status = "upcoming"
    elif now >= end:
        status = "achieved" if actual >= target else "missed"
    else:
        f = (now - start) / (end - start)
        expected = round(target * f, 2)
        days_left = max((end - now).days, 0)
        if actual >= target:
            status = "achieved"
        elif f < MIN_ELAPSED_FOR_PROJECTION:
            status = "on_track"  # too early to call anyone behind: a quiet first day is normal
        else:
            status = "on_track" if actual >= expected * ON_TRACK_SHARE else "behind"
        if f >= MIN_ELAPSED_FOR_PROJECTION:
            projected = round(actual / f, 2)
    return GoalOut(
        id=goal.id, month=goal.month, metric=goal.metric, target=target, salesperson_id=goal.salesperson_id,
        salesperson_name=name, actual=round(actual, 2), pct=pct, remaining=round(max(target - actual, 0), 2),
        status=status, expected_by_now=expected, projected=projected, days_left=days_left, can_edit=can_edit,
    )


def goals_for_month(db: Session, org_id: uuid.UUID, month: str, *, can_edit: bool, now: datetime | None = None) -> list[GoalOut]:
    goals = list(db.scalars(select(SalesGoal).where(SalesGoal.organization_id == org_id, SalesGoal.month == month)).all())
    if not goals:
        return []
    revenue, deals = totals(db, org_id, month)
    ids = [g.salesperson_id for g in goals if g.salesperson_id]
    names = dict(db.execute(select(Profile.id, Profile.full_name).where(Profile.id.in_(ids))).all()) if ids else {}
    out = [
        progress(g, _actual(g, revenue, deals), None if g.salesperson_id is None else names.get(g.salesperson_id, "Former teammate"), can_edit=can_edit, now=now)
        for g in goals
    ]
    # the team goal first, then people by name, revenue before deals
    out.sort(key=lambda o: (o.salesperson_id is not None, (o.salesperson_name or "").lower(), o.metric))
    return out


def check_achieved(db: Session, org_id: uuid.UUID, sale: Sale) -> int:
    """After a sale is recorded: tell people the first time a goal is reached. Does not commit."""
    month = f"{aware(sale.sold_at).year}-{aware(sale.sold_at).month:02d}"
    goals = list(
        db.scalars(
            select(SalesGoal).where(
                SalesGoal.organization_id == org_id, SalesGoal.month == month, SalesGoal.achieved_notified_at.is_(None),
                (SalesGoal.salesperson_id.is_(None)) | (SalesGoal.salesperson_id == sale.salesperson_id),
            )
        ).all()
    )
    if not goals:
        return 0
    revenue, deals = totals(db, org_id, month)
    told = 0
    for g in goals:
        if _actual(g, revenue, deals) < float(g.target):
            continue
        g.achieved_notified_at = utcnow()
        what = "revenue" if g.metric == "revenue" else "deals"
        if g.salesperson_id is None:
            people = [m for m in members_with_role(db, org_id, "employee")]
            title = f"The team reached its {month} {what} goal"
        else:
            name = db.scalar(select(Profile.full_name).where(Profile.id == g.salesperson_id)) or "A teammate"
            people = [g.salesperson_id, *members_with_role(db, org_id, "manager")]
            title = f"{name} reached their {month} {what} goal"
        told += notify(db, org_id, people, kind="goal.achieved", title=title, link="/goals", entity_type="goal", entity_id=g.id)
    return told


def can_set_for(month: str, now: datetime | None = None) -> str | None:
    """Returns a reason if goals cannot be set for this month, otherwise None."""
    now = now or utcnow()
    this = current_month(now)
    if month < this:
        return "Goals can only be set for this month or a later one."
    if month > shift_month(this, 12):
        return "Goals can be set up to 12 months ahead."
    return None