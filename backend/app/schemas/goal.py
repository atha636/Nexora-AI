import re
import uuid
from typing import Literal

from pydantic import BaseModel, Field, field_validator

Metric = Literal["revenue", "deals"]
GoalStatus = Literal["achieved", "on_track", "behind", "missed", "upcoming"]
MAX_TARGET = 1_000_000_000


class GoalCreate(BaseModel):
    month: str = Field(description='"YYYY-MM"')
    metric: Metric = "revenue"
    target: float = Field(gt=0, le=MAX_TARGET)
    salesperson_id: uuid.UUID | None = None  # empty = the whole team

    @field_validator("month")
    @classmethod
    def _month(cls, v: str) -> str:
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", v):
            raise ValueError('Month must look like "2026-12"')
        return v


class GoalUpdate(BaseModel):
    target: float = Field(gt=0, le=MAX_TARGET)


class GoalOut(BaseModel):
    id: uuid.UUID
    month: str
    metric: Metric
    target: float
    salesperson_id: uuid.UUID | None
    salesperson_name: str | None  # None for the team goal
    actual: float
    pct: float  # not capped: 120 means 20% over target
    remaining: float
    status: GoalStatus
    expected_by_now: float | None  # where you should be today to finish on target (current month only)
    projected: float | None  # month-end estimate at the current pace (current month only, once there is enough data)
    days_left: int | None
    can_edit: bool