import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, StringConstraints

from app.analyst.spec import AnalyticsQuery

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class PinCreate(BaseModel):
    title: Title
    query: AnalyticsQuery  # the same validated form the AI fills in; nothing free-form is stored
    shared: bool = False


class PinUpdate(BaseModel):
    title: Title | None = None
    shared: bool | None = None


class PinOut(BaseModel):
    id: uuid.UUID
    title: str
    shared: bool
    mine: bool
    owner_name: str | None
    query: dict
    result: dict | None  # computed fresh for this request
    error: str | None
    created_at: datetime


class PinList(BaseModel):
    items: list[PinOut]