"""Custom lead fields: the company defines them, and every value is checked against its definition on every write.

Values live in `leads.custom_data` keyed by the field's key. Unknown keys are refused (so nobody can stash arbitrary
data on a lead), and a value that no longer fits is refused with a plain message. Sending null or "" clears a value.
"""

import math
import re
import unicodedata
import uuid
from datetime import date

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import CustomField

MAX_FIELDS = 20
MAX_TEXT = 500


def make_key(label: str, taken: set[str]) -> str:
    """"Budget (INR)" -> "budget_inr"; adds _2, _3 ... when the key is already used."""
    ascii_label = unicodedata.normalize("NFKD", label).encode("ascii", "ignore").decode()
    base = re.sub(r"[^a-z0-9]+", "_", ascii_label.lower()).strip("_")[:30] or "field"
    if not base[0].isalpha():
        base = f"f_{base}"
    key, n = base, 2
    while key in taken:
        key = f"{base}_{n}"
        n += 1
    return key


def fields_for(db: Session, org_id: uuid.UUID) -> list[CustomField]:
    return list(
        db.scalars(
            select(CustomField).where(CustomField.organization_id == org_id).order_by(CustomField.position, CustomField.created_at)
        )
    )


def _bad(label: str, why: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{label}: {why}")


def _check_value(f: CustomField, v):
    if f.field_type == "text":
        if not isinstance(v, str):
            raise _bad(f.label, "must be text")
        v = v.strip()
        if len(v) > MAX_TEXT:
            raise _bad(f.label, f"is too long (at most {MAX_TEXT} characters)")
        return v or None
    if f.field_type == "number":
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            raise _bad(f.label, "must be a number")
        if abs(v) > 1e15:
            raise _bad(f.label, "is too large")
        return v
    if f.field_type == "date":
        try:
            if not isinstance(v, str):
                raise ValueError
            return date.fromisoformat(v).isoformat()
        except ValueError:
            raise _bad(f.label, "must be a date (YYYY-MM-DD)") from None
    if f.field_type == "select":
        if v not in (f.options or []):
            raise _bad(f.label, "must be one of the listed choices")
        return v
    if f.field_type == "checkbox":
        if not isinstance(v, bool):
            raise _bad(f.label, "must be yes or no")
        return v
    raise _bad(f.label, "has an unknown type")  # pragma: no cover


def merge_values(db: Session, org_id: uuid.UUID, incoming: dict | None, existing: dict | None = None) -> dict:
    """The lead's new custom_data: `existing` with `incoming` applied. Raises 422 on an unknown key or a bad value."""
    result = dict(existing or {})
    if not incoming:
        return result
    defs = {f.key: f for f in fields_for(db, org_id)}
    for key, value in incoming.items():
        f = defs.get(key)
        if f is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown custom field “{key}”")
        if value is None or (isinstance(value, str) and not value.strip()):
            result.pop(key, None)
            continue
        cleaned = _check_value(f, value)
        if cleaned is None:
            result.pop(key, None)
        else:
            result[key] = cleaned
    return result