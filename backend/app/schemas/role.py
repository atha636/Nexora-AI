import uuid
from datetime import datetime
from typing import Annotated

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

LeadScope = Literal["all", "team", "own"]
RoleName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=40)]


class CustomRoleCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: RoleName
    description: str | None = Field(default=None, max_length=200)
    permissions: list[str] = Field(default_factory=list, max_length=40)
    lead_scope: LeadScope = "all"


class CustomRoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: RoleName | None = None
    description: str | None = Field(default=None, max_length=200)
    permissions: list[str] | None = Field(default=None, max_length=40)
    lead_scope: LeadScope | None = None


class PermissionOut(BaseModel):
    key: str
    label: str
    description: str
    group: str
    sensitive: bool


class BuiltinRoleOut(BaseModel):
    key: str
    label: str
    summary: str
    permissions: list[str]
    members: int


class CustomRoleOut(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    permissions: list[str]
    lead_scope: str = "all"
    members: int
    created_at: datetime


class RoleOverview(BaseModel):
    builtin: list[BuiltinRoleOut]
    custom: list[CustomRoleOut]
    catalog: list[PermissionOut]
    you_can_grant_sensitive: bool  # only the owner can give out the powerful permissions
    employee_lead_scope: str = "all"  # what the built-in employee role can see: all | team | own
    your_lead_scope: str = "all"  # a role can't be given a wider view than yours