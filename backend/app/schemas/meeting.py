import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Place = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Agenda = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
Summary = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class MeetingCreate(BaseModel):
    lead_id: uuid.UUID
    title: Title
    starts_at: datetime
    duration_minutes: int = Field(30, ge=5, le=480)
    location: Place | None = None
    agenda: Agenda | None = None


class MeetingUpdate(BaseModel):
    title: Title | None = None
    starts_at: datetime | None = None
    duration_minutes: int | None = Field(None, ge=5, le=480)
    location: Place | None = None
    agenda: Agenda | None = None
    status: Literal["scheduled", "done", "cancelled"] | None = None


class MeetingOut(BaseModel):
    id: uuid.UUID
    lead_id: uuid.UUID
    lead_name: str | None
    organizer_id: uuid.UUID | None
    organizer_name: str | None
    title: str
    starts_at: datetime
    duration_minutes: int
    location: str | None
    agenda: str | None
    status: str
    summary: str | None
    created_at: datetime


class MeetingList(BaseModel):
    items: list[MeetingOut]
    total: int


class TranscriptIn(BaseModel):
    transcript: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=12000)]


class ProposedTask(BaseModel):
    title: Title
    due_in_days: int | None = Field(None, ge=0, le=90)


class MeetingNotesDraft(BaseModel):
    """What the AI suggests. Nothing is saved until a person approves it."""

    summary: str
    tasks: list[ProposedTask]
    model: str


class TaskToCreate(BaseModel):
    title: Title
    due_at: datetime | None = None


class ApplyNotes(BaseModel):
    summary: Summary
    tasks: list[TaskToCreate] = Field(default_factory=list, max_length=10)