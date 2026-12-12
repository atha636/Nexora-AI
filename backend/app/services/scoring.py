"""Lead scoring. A plain, explainable points system, not a black box: every score comes with the
reasons that produced it, so a salesperson can see why a lead is "hot" and what to do about it."""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Lead, LeadNote, Task, utcnow
from app.schemas.scoring import HotLead, LeadScore, Reason
from app.services.task_reminders import aware

BASE = 20
HOT, WARM = 70, 40
PRIORITY = {"high": 25, "medium": 12, "low": 0}
STATUS = {"new": 5, "contacted": 10, "qualified": 25}


def band_for(score: int) -> str:
    return "hot" if score >= HOT else "warm" if score >= WARM else "cold"


def score_lead(lead: Lead, *, open_tasks: int = 0, recent_notes: int = 0, now: datetime | None = None) -> LeadScore:
    now = now or utcnow()
    if lead.status in ("won", "lost"):
        return LeadScore(lead_id=lead.id, score=0, band="closed", reasons=[Reason(label=f"Already {lead.status}", points=0)])

    reasons: list[Reason] = [Reason(label="Starting score", points=BASE)]

    def add(label: str, points: int) -> None:
        reasons.append(Reason(label=label, points=points))

    if PRIORITY.get(lead.priority):
        add(f"{lead.priority.title()} priority", PRIORITY[lead.priority])
    if STATUS.get(lead.status):
        add(f"Status: {lead.status}", STATUS[lead.status])

    last = aware(lead.last_contacted_at) if lead.last_contacted_at else None
    created = aware(lead.created_at)
    if last:
        days = max((now - last).days, 0)
        if days <= 3:
            add("Contacted in the last 3 days", 15)
        elif days <= 7:
            add("Contacted in the last week", 10)
        elif days > 14:
            add(f"Not contacted for {days} days", -10)
    elif now - created > timedelta(days=3):
        add("Never contacted", -10)

    if lead.email:
        add("Has an email", 5)
    if lead.phone:
        add("Has a phone number", 5)
    if lead.company:
        add("Has a company", 5)
    if open_tasks:
        add("A follow-up is planned", 5)
    if recent_notes:
        add("Team notes in the last 2 weeks", 5)

    score = max(0, min(100, sum(r.points for r in reasons)))
    return LeadScore(lead_id=lead.id, score=score, band=band_for(score), reasons=reasons)


def _signals(db: Session, org_id: uuid.UUID, ids: list[uuid.UUID], now: datetime) -> tuple[dict, dict]:
    """Open-task and recent-note counts for many leads at once (two queries, not two per lead)."""
    if not ids:
        return {}, {}
    tasks = dict(
        db.execute(
            select(Task.lead_id, func.count()).where(Task.organization_id == org_id, Task.status == "open", Task.lead_id.in_(ids))
            .group_by(Task.lead_id)
        ).all()
    )
    notes = dict(
        db.execute(
            select(LeadNote.lead_id, func.count()).where(
                LeadNote.organization_id == org_id, LeadNote.lead_id.in_(ids), LeadNote.created_at >= now - timedelta(days=14)
            ).group_by(LeadNote.lead_id)
        ).all()
    )
    return tasks, notes


def score_many(db: Session, org_id: uuid.UUID, leads: list[Lead], now: datetime | None = None) -> list[LeadScore]:
    now = now or utcnow()
    tasks, notes = _signals(db, org_id, [lead.id for lead in leads], now)
    return [score_lead(lead, open_tasks=tasks.get(lead.id, 0), recent_notes=notes.get(lead.id, 0), now=now) for lead in leads]


MAX_SCORED = 2000  # keeps the "hot leads" list quick on a free-tier server


def hot_leads(db: Session, org_id: uuid.UUID, limit: int = 8, extra: list | None = None) -> list[HotLead]:
    leads = list(
        db.scalars(
            select(Lead).where(Lead.organization_id == org_id, Lead.status.notin_(("won", "lost")), *(extra or []))
            .order_by(Lead.updated_at.desc()).limit(MAX_SCORED)
        ).all()
    )
    scored = sorted(zip(score_many(db, org_id, leads), leads), key=lambda p: (-p[0].score, p[1].name.lower()))
    return [
        HotLead(**s.model_dump(), name=lead.name, company=lead.company, city=lead.city, status=lead.status, priority=lead.priority)
        for s, lead in scored[:limit]
    ]