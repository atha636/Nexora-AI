import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

TeamName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
RuleName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
Mode = Literal["team", "balanced"]
LeadScope = Literal["all", "team", "own"]


class TeamCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: TeamName
    description: str | None = Field(default=None, max_length=200)
    member_ids: list[uuid.UUID] = Field(default_factory=list, max_length=200)


class TeamUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: TeamName | None = None
    description: str | None = Field(default=None, max_length=200)


class TeamMembersSet(BaseModel):
    model_config = ConfigDict(extra="forbid")

    member_ids: list[uuid.UUID] = Field(max_length=200)


class TeamMemberRef(BaseModel):
    id: uuid.UUID
    full_name: str


class TeamOut(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    members: list[TeamMemberRef]
    lead_count: int
    created_at: datetime


class _RuleFields(BaseModel):
    @field_validator("city", "source", mode="before", check_fields=False)
    @classmethod
    def _blank_to_none(cls, v):
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v


class RuleCreate(_RuleFields):
    model_config = ConfigDict(extra="forbid")

    name: RuleName
    city: str | None = Field(default=None, max_length=80)
    source: str | None = Field(default=None, max_length=80)
    priority: Literal["low", "medium", "high"] | None = None
    team_id: uuid.UUID
    mode: Mode = "team"
    is_active: bool = True


class RuleUpdate(_RuleFields):
    model_config = ConfigDict(extra="forbid")

    name: RuleName | None = None
    city: str | None = Field(default=None, max_length=80)
    source: str | None = Field(default=None, max_length=80)
    priority: Literal["low", "medium", "high"] | None = None
    team_id: uuid.UUID | None = None
    mode: Mode | None = None
    is_active: bool | None = None


class RuleOut(BaseModel):
    id: uuid.UUID
    name: str
    position: int
    is_active: bool
    city: str | None
    source: str | None
    priority: str | None
    team_id: uuid.UUID
    team_name: str
    mode: str


class RuleOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: list[uuid.UUID] = Field(min_length=1, max_length=50)


class ApplyBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dry_run: bool = True


class ApplyPerRule(BaseModel):
    rule_id: uuid.UUID
    name: str
    count: int


class ApplyResult(BaseModel):
    dry_run: bool
    checked: int  # unassigned leads looked at (at most 1,000 at a time)
    matched: int
    unmatched: int
    by_rule: list[ApplyPerRule]


class ScopeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scope: LeadScope