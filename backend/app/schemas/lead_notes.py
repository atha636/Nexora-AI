"""Notes on a lead. Everyone in the organization can read and write them; people can edit their own,
and managers can pin or remove anyone's. @mentions notify the teammate and are checked on the server."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import ROLE_RANK, AuthContext, get_auth_context, log_activity
from app.core.ratelimit import rate_limit
from app.db.models import Lead, LeadNote, OrganizationMember, Profile, utcnow
from app.db.session import get_db
from app.schemas.lead_note import MentionOut, NoteCreate, NoteOut, NoteUpdate
from app.services.notify import notify
from app.services.task_reminders import aware

router = APIRouter(prefix="/leads/{lead_id}/notes", tags=["notes"])

MAX_NOTES_PER_LEAD = 200


def _is_manager(ctx: AuthContext) -> bool:
    return ROLE_RANK[ctx.role] >= ROLE_RANK["manager"]


def _lead(db: Session, ctx: AuthContext, lead_id: uuid.UUID) -> Lead:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id, Lead.organization_id == ctx.organization_id))
    if lead is None:  # another organization's lead looks exactly like a missing one
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
    return lead


def _note(db: Session, ctx: AuthContext, lead_id: uuid.UUID, note_id: uuid.UUID) -> LeadNote:
    n = db.scalar(
        select(LeadNote).where(LeadNote.id == note_id, LeadNote.lead_id == lead_id, LeadNote.organization_id == ctx.organization_id)
    )
    if n is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Note not found")
    return n


def _members(db: Session, ctx: AuthContext, ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    """id -> name for people in the caller's organization. Anyone else in the list is an error."""
    ids = list(dict.fromkeys(ids))
    if not ids:
        return {}
    rows = db.execute(
        select(Profile.id, Profile.full_name)
        .join(OrganizationMember, OrganizationMember.profile_id == Profile.id)
        .where(OrganizationMember.organization_id == ctx.organization_id, Profile.id.in_(ids))
    ).all()
    found = {pid: name for pid, name in rows}
    if len(found) != len(ids):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Someone you mentioned is not in your organization")
    return found


def _out(db: Session, ctx: AuthContext, n: LeadNote, names: dict[uuid.UUID, str] | None = None) -> NoteOut:
    ids = [uuid.UUID(str(i)) for i in (n.mentions or [])]
    lookup = names if names is not None else {}
    missing = [i for i in ids + ([n.author_id] if n.author_id else []) if i not in lookup]
    if missing:
        for pid, name in db.execute(select(Profile.id, Profile.full_name).where(Profile.id.in_(missing))).all():
            lookup[pid] = name
    mine = n.author_id == ctx.user.id
    return NoteOut(
        id=n.id, lead_id=n.lead_id, body=n.body, author_id=n.author_id,
        author_name=lookup.get(n.author_id) if n.author_id else None,
        mentions=[MentionOut(id=i, name=lookup[i]) for i in ids if i in lookup],
        pinned=n.pinned, can_edit=mine, can_delete=mine or _is_manager(ctx),
        created_at=aware(n.created_at), edited_at=aware(n.edited_at) if n.edited_at else None,
    )


def _tell(db: Session, ctx: AuthContext, lead: Lead, n: LeadNote, people: list[uuid.UUID]) -> None:
    snippet = n.body if len(n.body) <= 120 else n.body[:117] + "..."
    notify(
        db, ctx.organization_id, people, kind="note.mention", title=f"{ctx.user.full_name} mentioned you on {lead.name}",
        body=snippet, link=f"/leads/{lead.id}", entity_type="lead", entity_id=lead.id, exclude=ctx.user.id,
    )


@router.get("", response_model=list[NoteOut])
def list_notes(lead_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> list[NoteOut]:
    _lead(db, ctx, lead_id)
    rows = db.scalars(
        select(LeadNote).where(LeadNote.lead_id == lead_id, LeadNote.organization_id == ctx.organization_id)
        .order_by(LeadNote.pinned.desc(), LeadNote.created_at.desc()).limit(MAX_NOTES_PER_LEAD)
    ).all()
    names: dict[uuid.UUID, str] = {}
    return [_out(db, ctx, n, names) for n in rows]


@router.post("", response_model=NoteOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(rate_limit("lead_note", 30))])
def add_note(
    lead_id: uuid.UUID, body: NoteCreate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> NoteOut:
    lead = _lead(db, ctx, lead_id)
    names = _members(db, ctx, body.mentions)
    count = db.query(LeadNote).filter(LeadNote.lead_id == lead_id).count()
    if count >= MAX_NOTES_PER_LEAD:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"A lead can have up to {MAX_NOTES_PER_LEAD} notes.")
    n = LeadNote(
        organization_id=ctx.organization_id, lead_id=lead_id, author_id=ctx.user.id, body=body.body,
        mentions=[str(i) for i in names],
    )
    db.add(n)
    db.flush()
    mentioned = list(names)
    _tell(db, ctx, lead, n, mentioned)
    # The person who owns the lead hears about new notes even without being mentioned.
    if lead.assigned_to and lead.assigned_to not in mentioned and lead.assigned_to != ctx.user.id:
        notify(
            db, ctx.organization_id, [lead.assigned_to], kind="note.added", title=f"New note on {lead.name}",
            body=n.body[:120], link=f"/leads/{lead.id}", entity_type="lead", entity_id=lead.id, exclude=ctx.user.id,
        )
    # Only the lead's name is logged, never the note text.
    log_activity(db, ctx, entity_type="lead", entity_id=lead.id, action="note.added", details={"name": lead.name})
    db.commit()
    db.refresh(n)
    return _out(db, ctx, n, {**names, ctx.user.id: ctx.user.full_name})


@router.patch("/{note_id}", response_model=NoteOut)
def update_note(
    lead_id: uuid.UUID, note_id: uuid.UUID, body: NoteUpdate,
    ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db),
) -> NoteOut:
    lead = _lead(db, ctx, lead_id)
    n = _note(db, ctx, lead_id, note_id)
    changes = body.model_dump(exclude_unset=True)
    mine = n.author_id == ctx.user.id
    if ("body" in changes or "mentions" in changes) and not mine:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only edit your own notes")
    if "pinned" in changes and not (mine or _is_manager(ctx)):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the author or a manager can pin a note")
    if changes.get("body") is None and "body" in changes:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A note cannot be empty")
    if "pinned" in changes and changes["pinned"] is not None:
        n.pinned = changes["pinned"]
    if "body" in changes or "mentions" in changes:
        names = _members(db, ctx, [uuid.UUID(str(i)) for i in (changes.get("mentions") if changes.get("mentions") is not None else n.mentions)])
        old = {str(i) for i in (n.mentions or [])}
        if "body" in changes:
            n.body = changes["body"]
        n.mentions = [str(i) for i in names]
        n.edited_at = utcnow()
        _tell(db, ctx, lead, n, [i for i in names if str(i) not in old])  # only people who are newly mentioned
    db.commit()
    db.refresh(n)
    return _out(db, ctx, n, {})


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    lead_id: uuid.UUID, note_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> Response:
    _lead(db, ctx, lead_id)
    n = _note(db, ctx, lead_id, note_id)
    if n.author_id != ctx.user.id and not _is_manager(ctx):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only delete your own notes")
    db.delete(n)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)