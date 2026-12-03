import re
import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator

Kind = Literal["email", "whatsapp"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]

# The only placeholders that exist. Anything else in {{double braces}} is a typo and is rejected when saving.
PLACEHOLDERS: dict[str, str] = {
    "first_name": "The lead's first name",
    "lead_name": "The lead's full name",
    "company": "The lead's company",
    "city": "The lead's city",
    "my_name": "Your name",
    "org_name": "Your organization's name",
}
PLACEHOLDER_RE = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}")
WHATSAPP_MAX = 1000  # keeps the wa.me link short enough to open reliably


def check_placeholders(text: str) -> None:
    bad = sorted({m for m in PLACEHOLDER_RE.findall(text) if m not in PLACEHOLDERS})
    if bad:
        raise ValueError(f"Unknown placeholder {{{{{bad[0]}}}}}. Use: " + ", ".join("{{" + k + "}}" for k in PLACEHOLDERS))


class TemplateBase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    kind: Kind = "email"
    subject: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]

    @model_validator(mode="after")
    def _check(self):
        if "\n" in self.subject or "\r" in self.subject:
            raise ValueError("The subject must be a single line")
        if self.kind == "email" and not self.subject:
            raise ValueError("An email template needs a subject")
        if self.kind == "whatsapp":
            if self.subject:
                raise ValueError("A WhatsApp template has no subject")
            if len(self.body) > WHATSAPP_MAX:
                raise ValueError(f"A WhatsApp message can be up to {WHATSAPP_MAX} characters")
        check_placeholders(self.subject)
        check_placeholders(self.body)
        return self


class TemplateCreate(TemplateBase):
    pass


class TemplateUpdate(TemplateBase):
    """The whole template is sent again, so the rules above can always be checked together."""


class TemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    kind: Kind
    subject: str
    body: str
    created_by: uuid.UUID | None
    author_name: str | None = None
    can_edit: bool = False
    created_at: datetime
    updated_at: datetime


class RenderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lead_id: uuid.UUID


class Rendered(BaseModel):
    subject: str
    body: str
    to_email: str | None
    phone: str | None
    missing: list[str]  # lead details the template wanted but the lead does not have


class TemplateMeta(BaseModel):
    placeholders: dict[str, str]
    whatsapp_max: int


class FromTemplate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lead_id: uuid.UUID
    template_id: uuid.UUID


class ContactLog(BaseModel):
    model_config = ConfigDict(extra="forbid")

    channel: Literal["call", "whatsapp", "email"]