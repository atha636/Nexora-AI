import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class FeedbackIn(BaseModel):
    rating: Literal["up", "down"]
    reason: str | None = Field(None, max_length=300)

    @field_validator("reason")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        v = " ".join((v or "").split())
        return v or None


class FeedbackOut(BaseModel):
    message_id: uuid.UUID
    rating: str
    reason: str | None


class ToolReliability(BaseModel):
    tool: str
    calls: int
    errors: int
    blocked: int
    reliability: float  # share of calls that did not error
    avg_ms: int


class DayPoint(BaseModel):
    day: date
    runs: int
    failed: int
    up: int
    down: int


class FailureReason(BaseModel):
    reason: str
    count: int


class NeedsAttention(BaseModel):
    feedback_id: uuid.UUID
    trace_id: str | None
    user_name: str | None
    reason: str | None
    created_at: datetime


class QualityOverview(BaseModel):
    days: int
    runs: int
    success_rate: float | None  # completed / finished runs
    p50_ms: int | None
    p95_ms: int | None
    avg_tool_calls: float | None
    avg_tokens: int | None
    up: int
    down: int
    satisfaction: float | None  # up / (up + down)
    feedback_coverage: float | None  # rated answers / answers given
    daily: list[DayPoint]
    tools: list[ToolReliability]
    failure_reasons: list[FailureReason]
    needs_attention: list[NeedsAttention]