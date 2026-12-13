import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=300)]
PlanName = Literal["free", "pro", "enterprise"]
Limit = Annotated[int, Field(ge=0, le=10_000_000)]


class LimitInfo(BaseModel):
    used: int
    limit: int | None  # None = no limit
    overridden: bool = False  # true when this company has its own number instead of the plan's


class OwnerRef(BaseModel):
    id: uuid.UUID
    full_name: str
    email: str


class CompanyRow(BaseModel):
    id: uuid.UUID
    name: str
    status: str
    plan: str
    created_at: datetime
    owner: OwnerRef | None
    members: int
    leads: int
    documents: int
    last_activity: datetime | None


class CompanyList(BaseModel):
    items: list[CompanyRow]
    total: int
    page: int
    page_size: int


class AuditEntry(BaseModel):
    id: uuid.UUID
    created_at: datetime
    actor_email: str
    action: str
    organization_id: uuid.UUID | None
    organization_name: str | None
    details: dict | None


class AuditList(BaseModel):
    items: list[AuditEntry]
    total: int


class CompanyDetail(BaseModel):
    id: uuid.UUID
    name: str
    status: str
    suspended_at: datetime | None
    suspended_reason: str | None
    plan: str
    plan_label: str
    created_at: datetime
    owners: list[OwnerRef]
    usage: dict[str, LimitInfo]
    last_activity: datetime | None
    recent_audit: list[AuditEntry]


class PlanUpdate(BaseModel):
    """Only the fields you send change. Send a limit as null to go back to the plan's own number."""

    model_config = ConfigDict(extra="forbid")

    plan: PlanName | None = None
    member_limit: Limit | None = None
    lead_limit: Limit | None = None
    document_limit: Limit | None = None


class SuspendBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: Reason


class ViewBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: Reason  # why support needs to look; shown to the company's owners


class ViewSession(BaseModel):
    session_id: uuid.UUID
    token: str
    expires_at: datetime
    organization_id: uuid.UUID
    organization_name: str


class PlatformOverview(BaseModel):
    companies: int
    active: int
    suspended: int
    new_last_30_days: int
    members: int
    leads: int
    by_plan: dict[str, int]
    open_support_sessions: int


class SupportAccessEntry(BaseModel):
    id: uuid.UUID
    admin_name: str
    reason: str
    started_at: datetime
    expires_at: datetime
    ended_at: datetime | None


class PlanUsage(BaseModel):
    plan: str
    plan_label: str
    usage: dict[str, LimitInfo]