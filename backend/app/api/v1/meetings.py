"""Meetings with leads: schedule, list, export to a calendar, and turn a transcript into approved notes and tasks."""

import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity
from app.core.ratelimit import rate_limit
from app.db.models import Lead, Meeting, Profile, Task, utcnow
from app.db.session import get_db
from app.schemas.meeting import (
    ApplyNotes,
    MeetingCreate,
    MeetingList,
    MeetingNotesDraft,
    MeetingOut,
    MeetingUpdate,
    TranscriptIn,
)
from app.services.access import get_visible_lead
from app.services.ics import build_ics
from app.services.llm import LLMClient, LLMError, get_llm
from app.services.meeting_notes import draft_notes
from app.services.task_reminders import aware

router = APIRouter(prefix="/meetings", tags=["meetings"])


def _is_manager(ctx: AuthContext) -> bool:
    return ctx.can("team.view_work")


def _out(db: Session, m: Meeting) -> MeetingOut:
    lead = db.get(Lead, m.lead_id)
    who = db.get(Profile, m.organizer_id) if m.organizer_id else None
    return MeetingOut(
        id=m.id, lead_id=m.lead_id, lead_name=lead.name if lead else None, organizer_id=m.organizer_id,
        organizer_name=who.full_name if who else None, title=m.title, starts_at=aware(m.starts_at),
        duration_minutes=m.duration_minutes, location=m.location, agenda=m.agenda, status=m.status,
        summary=m.summary, created_at=aware(m.created_at),
    )


def _get(db: Session, ctx: AuthContext, meeting_id: uuid.UUID) -> Meeting:
    m = db.scalar(select(Meeting).where(Meeting.id == meeting_id, Meeting.organization_id == ctx.organization_id))
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    get_visible_lead(db, ctx, m.lead_id)  # a meeting is only as visible as its lead
    return m


def _get_editable(db: Session, ctx: AuthContext, meeting_id: uuid.UUID) -> Meeting:
    m = _get(db, ctx, meeting_id)
    if not (_is_manager(ctx) or m.organizer_id == ctx.user.id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change your own meetings")
    return m


@router.get("", response_model=MeetingList)
def list_meetings(
    scope: str = Query("mine", pattern="^(mine|all)$"),
    state: str = Query("upcoming", pattern="^(upcoming|past|all)$"),
    lead_id: uuid.UUID | None = None,
    limit: int = Query(100, ge=1, le=200),
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> MeetingList:
    q = select(Meeting).where(Meeting.organization_id == ctx.organization_id)
    if lead_id is not None:
        get_visible_lead(db, ctx, lead_id)  # 404 unless this person may see the lead
        q = q.where(Meeting.lead_id == lead_id)
    elif scope == "all":
        if not _is_manager(ctx):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only managers can see everyone's meetings")
    else:
        q = q.where(Meeting.organizer_id == ctx.user.id)
    now = utcnow()
    if state == "upcoming":
        q = q.where(Meeting.starts_at >= now - timedelta(hours=1), Meeting.status == "scheduled")
    elif state == "past":
        q = q.where((Meeting.starts_at < now - timedelta(hours=1)) | (Meeting.status != "scheduled"))
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    order = Meeting.starts_at.desc() if state == "past" else Meeting.starts_at.asc()
    rows = db.scalars(q.order_by(order).limit(limit)).all()
    return MeetingList(items=[_out(db, m) for m in rows], total=total)


@router.post("", response_model=MeetingOut, status_code=status.HTTP_201_CREATED)
def create_meeting(body: MeetingCreate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> MeetingOut:
    lead = get_visible_lead(db, ctx, body.lead_id)
    m = Meeting(
        organization_id=ctx.organization_id, lead_id=lead.id, organizer_id=ctx.user.id, title=body.title,
        starts_at=body.starts_at, duration_minutes=body.duration_minutes, location=body.location or None,
        agenda=body.agenda or None,
    )
    db.add(m)
    db.flush()
    log_activity(db, ctx, entity_type="lead", entity_id=lead.id, action="meeting.scheduled", details={"title": m.title})
    db.commit()
    return _out(db, m)


@router.get("/{meeting_id}", response_model=MeetingOut)
def get_meeting(meeting_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> MeetingOut:
    return _out(db, _get(db, ctx, meeting_id))


@router.patch("/{meeting_id}", response_model=MeetingOut)
def update_meeting(
    meeting_id: uuid.UUID, body: MeetingUpdate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> MeetingOut:
    m = _get_editable(db, ctx, meeting_id)
    sent = body.model_fields_set
    if "title" in sent and body.title:
        m.title = body.title
    if "starts_at" in sent and body.starts_at:
        m.starts_at = body.starts_at
    if "duration_minutes" in sent and body.duration_minutes:
        m.duration_minutes = body.duration_minutes
    if "location" in sent:
        m.location = body.location or None
    if "agenda" in sent:
        m.agenda = body.agenda or None
    if "status" in sent and body.status and body.status != m.status:
        m.status = body.status
        log_activity(db, ctx, entity_type="lead", entity_id=m.lead_id, action=f"meeting.{body.status}", details={"title": m.title})
    db.commit()
    return _out(db, m)


@router.delete("/{meeting_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meeting(meeting_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    m = _get_editable(db, ctx, meeting_id)
    db.delete(m)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{meeting_id}/calendar.ics")
def calendar_file(meeting_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    m = _get(db, ctx, meeting_id)
    lead = db.get(Lead, m.lead_id)
    body = build_ics(
        uid=str(m.id), title=m.title, starts_at=aware(m.starts_at), minutes=m.duration_minutes,
        location=m.location, agenda=m.agenda, with_name=lead.name if lead else None,
    )
    return Response(body, media_type="text/calendar; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="meeting.ics"'})


@router.post(
    "/{meeting_id}/notes/draft", response_model=MeetingNotesDraft, dependencies=[Depends(rate_limit("meeting_notes", 10))]
)
def draft(
    meeting_id: uuid.UUID,
    body: TranscriptIn,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
    llm: LLMClient = Depends(get_llm),
) -> MeetingNotesDraft:
    """Suggest a summary and follow-up tasks. Read-only: nothing is saved until /notes/apply."""
    m = _get_editable(db, ctx, meeting_id)
    lead = db.get(Lead, m.lead_id)
    try:
        return draft_notes(llm, lead.name if lead else "the lead", m.title, body.transcript)
    except LLMError as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from None


@router.post("/{meeting_id}/notes/apply", response_model=MeetingOut)
def apply_notes(
    meeting_id: uuid.UUID, body: ApplyNotes, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> MeetingOut:
    """The approval step: saves the (edited) summary, marks the meeting done and creates the chosen tasks for the
    person approving. What is created is exactly what this request lists, never what the AI first suggested."""
    m = _get_editable(db, ctx, meeting_id)
    m.summary = body.summary
    m.status = "done"
    for t in body.tasks:
        db.add(Task(
            organization_id=ctx.organization_id, lead_id=m.lead_id, title=t.title, due_at=t.due_at,
            assigned_to=ctx.user.id, created_by=ctx.user.id,
        ))
    log_activity(
        db, ctx, entity_type="lead", entity_id=m.lead_id, action="meeting.notes_saved",
        details={"title": m.title, "tasks": len(body.tasks)},
    )
    db.commit()
    return _out(db, m)