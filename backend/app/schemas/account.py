import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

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
    """Give a teammate a built-in role OR a custom role (exactly one of the two)."""

    model_config = ConfigDict(extra="forbid")

    # "owner" can never be granted through the API.
    role: Literal["admin", "manager", "employee"] | None = None
    custom_role_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _exactly_one(self):
        if (self.role is None) == (self.custom_role_id is None):
            raise ValueError("Send either role or custom_role_id")
        return self


class MemberRef(BaseModel):
    id: uuid.UUID