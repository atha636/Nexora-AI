import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

Name80 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Title120 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Priority = Literal["low", "medium", "high"]


class LeadFormCreate(BaseModel):
    name: Name80
    title: Title120
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    success_message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)] = "Thanks! We'll be in touch soon."
    ask_phone: bool = True
    ask_company: bool = False
    ask_city: bool = False
    ask_message: bool = True
    default_priority: Priority = "medium"
    assigned_to: uuid.UUID | None = None


class LeadFormUpdate(BaseModel):
    name: Name80 | None = None
    title: Title120 | None = None
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    success_message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)] | None = None
    ask_phone: bool | None = None
    ask_company: bool | None = None
    ask_city: bool | None = None
    ask_message: bool | None = None
    default_priority: Priority | None = None
    assigned_to: uuid.UUID | None = None
    is_active: bool | None = None


class LeadFormOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    slug: str
    title: str
    description: str | None
    success_message: str
    ask_phone: bool
    ask_company: bool
    ask_city: bool
    ask_message: bool
    default_priority: str
    assigned_to: uuid.UUID | None
    is_active: bool
    created_at: datetime
    leads_total: int = 0
    leads_today: int = 0


class PublicForm(BaseModel):
    """Everything an anonymous visitor may learn about a form. No ids, no internal settings."""

    title: str
    description: str | None
    organization_name: str
    ask_phone: bool
    ask_company: bool
    ask_city: bool
    ask_message: bool
    token: str


class PublicSubmit(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    email: EmailStr | None = None
    phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)] | None = None
    company: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    city: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None = None
    message: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None
    website: str | None = Field(default=None, max_length=200)  # honeypot: real people never see or fill it
    token: str = Field(max_length=200)


class PublicResult(BaseModel):
    ok: bool = True
    message: str