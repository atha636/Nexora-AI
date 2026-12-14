import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator

FieldType = Literal["text", "number", "date", "select", "checkbox"]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Option = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


def _clean_options(v: list[str] | None) -> list[str] | None:
    if v is None:
        return None
    seen: list[str] = []
    for o in v:
        if o.lower() not in (x.lower() for x in seen):
            seen.append(o)
    if len(seen) > 30:
        raise ValueError("At most 30 choices")
    return seen


class CustomFieldCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: Label
    field_type: FieldType
    options: list[Option] | None = None

    _opts = field_validator("options")(_clean_options)


class CustomFieldUpdate(BaseModel):
    """The type and key never change, because that would break the values people already entered."""

    model_config = ConfigDict(extra="forbid")

    label: Label | None = None
    options: list[Option] | None = None

    _opts = field_validator("options")(_clean_options)

    @field_validator("label")
    @classmethod
    def _not_null(cls, v):
        if v is None:
            raise ValueError("This field cannot be empty")
        return v


class CustomFieldOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: list[uuid.UUID]


class CustomFieldOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    key: str
    label: str
    field_type: str
    options: list[str] | None
    position: int