from typing import Literal

from pydantic import BaseModel

# The lead fields a file column can be mapped to.
IMPORT_FIELDS = (
    "name", "email", "phone", "company", "city", "source", "status", "priority", "assigned_email", "last_contacted_at",
)
FIELD_LABELS = {
    "name": "Name", "email": "Email", "phone": "Phone", "company": "Company", "city": "City", "source": "Source",
    "status": "Status", "priority": "Priority", "assigned_email": "Assigned to (email)", "last_contacted_at": "Last contacted",
}


class ImportRowOut(BaseModel):
    row: int  # the row number as you see it in Excel (the header is row 1)
    status: Literal["ok", "error", "duplicate"]
    message: str | None = None
    values: dict[str, str | None]


class ImportPreview(BaseModel):
    filename: str
    headers: list[str]
    mapping: dict[str, str | None]  # lead field -> the file column used for it
    total_rows: int
    ok: int
    errors: int
    duplicates: int
    rows: list[ImportRowOut]  # the first rows, for the preview table
    problems: list[ImportRowOut]  # rows that will be skipped, with the reason (first 50)
    can_import: bool
    note: str | None = None


class ImportResult(BaseModel):
    created: int
    skipped_duplicates: int
    failed: int
    problems: list[ImportRowOut]