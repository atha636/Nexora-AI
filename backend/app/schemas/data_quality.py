import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class QualitySummary(BaseModel):
    total_leads: int
    clean_leads: int
    score_pct: float
    issue_counts: dict[str, int]
    issue_labels: dict[str, str]
    duplicate_groups: int
    duplicate_leads: int
    scanned_limit_hit: bool


class IssueLead(BaseModel):
    id: uuid.UUID
    name: str
    email: str | None
    phone: str | None
    issues: list[str]


class IssueList(BaseModel):
    items: list[IssueLead]
    total: int


class DupLead(BaseModel):
    id: uuid.UUID
    name: str
    email: str | None
    phone: str | None
    company: str | None
    city: str | None
    status: str
    created_at: datetime
    completeness: int


class DupGroupOut(BaseModel):
    id: str
    confidence: str
    reasons: list[str]
    leads: list[DupLead]
    suggested_keep_id: uuid.UUID
    hidden_members: int


class DupList(BaseModel):
    items: list[DupGroupOut]
    total: int


class MergeRequest(BaseModel):
    keep_id: uuid.UUID
    merge_ids: list[uuid.UUID] = Field(min_length=1, max_length=9)


class MergePreview(BaseModel):
    keep_id: uuid.UUID
    keep_name: str
    merging: list[str]
    fills: dict[str, str]
    fill_sources: dict[str, str]
    conflicts: list[dict]
    custom_fills: list[str]
    last_contacted_changes: bool
    moves: dict[str, int]


class MergeResult(BaseModel):
    keep_id: uuid.UUID
    merged: int
    moved: dict[str, int]