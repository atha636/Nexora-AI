import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.auth import Name, Password


class ProfileUpdate(BaseModel):
    full_name: Name


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    new_password: Password


class OrganizationUpdate(BaseModel):
    """Change the name and/or brand colour; send only what changes. `brand_color: ""` clears the colour."""

    model_config = ConfigDict(extra="forbid")

    name: Name | None = None
    brand_color: str | None = Field(default=None, pattern=r"^(#[0-9a-fA-F]{6})?$")


class RoleUpdate(BaseModel):
    # "owner" can never be granted through the API.
    role: Literal["admin", "manager", "employee"]


class MemberRef(BaseModel):
    id: uuid.UUID