import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

NoteBody = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class NoteCreate(BaseModel):
    body: NoteBody
    # Teammates picked from the @ list. Each one is checked against the organization on the server.
    mentions: list[uuid.UUID] = Field(default_factory=list, max_length=10)


class NoteUpdate(BaseModel):
    """Only the fields that are sent change. The text and mentions can be edited by the author only."""

    body: NoteBody | None = None
    mentions: list[uuid.UUID] | None = Field(None, max_length=10)
    pinned: bool | None = None


class MentionOut(BaseModel):
    id: uuid.UUID
    name: str


class NoteOut(BaseModel):
    id: uuid.UUID
    lead_id: uuid.UUID
    body: str
    author_id: uuid.UUID | None
    author_name: str | None
    mentions: list[MentionOut]
    pinned: bool
    can_edit: bool
    can_delete: bool
    created_at: datetime
    edited_at: datetime | None