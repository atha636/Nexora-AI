import uuid
from typing import Literal

from pydantic import BaseModel, Field

Band = Literal["hot", "warm", "cold", "closed"]


class Reason(BaseModel):
    label: str
    points: int


class NextAction(BaseModel):
    kind: Literal["email", "call", "task", "reach", "decide", "none"]
    title: str
    detail: str
    urgency: Literal["high", "normal", "low"]


class LeadScore(BaseModel):
    lead_id: uuid.UUID
    score: int  # 0-100; 0 for leads that are already won or lost
    band: Band
    reasons: list[Reason]
    next_action: NextAction | None = None


class HotLead(LeadScore):
    name: str
    company: str | None
    city: str | None
    status: str
    priority: str


class ScoreLookup(BaseModel):
    ids: list[uuid.UUID] = Field(max_length=100)


class ForecastPoint(BaseModel):
    month: str  # "YYYY-MM"
    revenue: float | None  # actual, for past months
    forecast: float | None  # expected, for coming months
    low: float | None
    high: float | None
    partial: bool = False  # the current month is still in progress


class Pipeline(BaseModel):
    open_leads: int
    win_rate_pct: float
    win_rate_basis: str  # where the rate came from, so nobody mistakes a default for data
    avg_deal: float
    expected_deals: float
    expected_revenue: float


class Forecast(BaseModel):
    points: list[ForecastPoint]
    enough_data: bool
    confidence: Literal["low", "medium", "high"]
    trend_pct: float | None  # slope of the fitted line, as % of the average month, per month
    next_month: float | None
    method: str
    pipeline: Pipeline
    note: str