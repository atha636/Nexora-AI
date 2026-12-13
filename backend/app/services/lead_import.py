"""Reads a CSV or Excel file and turns its rows into leads.

Nothing here trusts the file or the earlier preview: every import re-reads the file and re-checks every row
with the same rules as creating a lead by hand. Formulas in Excel files are never evaluated (cached values only)."""

import csv
import io
import re
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import get_args

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, log_activity
from app.services.assignment import Assigner, finish_new_lead
from app.services.plans import ensure_room
from app.core.config import get_settings
from app.db.models import Lead, OrganizationMember, Profile
from app.schemas.lead import LeadCreate, LeadPriority, LeadStatus
from app.schemas.lead_import import FIELD_LABELS, IMPORT_FIELDS, ImportResult, ImportRowOut

LEAD_STATUS_VALUES = get_args(LeadStatus)
LEAD_PRIORITY_VALUES = get_args(LeadPriority)
MAX_COLUMNS = 60
MAX_UNZIPPED_BYTES = 20 * 1024 * 1024  # a small .xlsx must not unpack into something huge
MAX_RAW_ROWS = 20_000  # spreadsheets can claim a million empty rows

ALIASES: dict[str, tuple[str, ...]] = {
    "name": ("name", "full name", "fullname", "lead name", "contact", "contact name", "customer", "customer name", "नाम"),
    "email": ("email", "e mail", "email address", "mail", "ईमेल"),
    "phone": ("phone", "phone number", "mobile", "mobile number", "mobile no", "contact number", "telephone", "tel", "whatsapp", "मोबाइल"),
    "company": ("company", "company name", "organization", "organisation", "firm", "business"),
    "city": ("city", "town", "location", "शहर"),
    "source": ("source", "lead source", "channel", "origin"),
    "status": ("status", "stage", "lead status"),
    "priority": ("priority", "lead priority", "importance"),
    "assigned_email": ("assigned to", "assigned email", "assigned to email", "owner", "owner email", "assignee", "sales rep", "salesperson"),
    "last_contacted_at": ("last contacted", "last contacted at", "last contact", "last contact date", "last contacted date"),
}

DATE_FORMATS = ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%Y/%m/%d", "%d %b %Y", "%d %B %Y")

TEMPLATE_CSV = (
    "Name,Email,Phone,Company,City,Source,Status,Priority,Assigned to (email),Last contacted\n"
    "Priya Sharma,priya@example.com,+91 98765 43210,Acme Pvt Ltd,Delhi,Website,new,high,,\n"
    "Rahul Verma,rahul@example.com,9123456780,Verma Traders,Pune,Referral,contacted,medium,,25/11/2026\n"
)


class ImportFileError(ValueError):
    """A problem with the file as a whole. The message is safe and friendly to show."""


def _norm_header(h: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[_\-.]+", " ", h.strip().lower()))


def _cell(v: object) -> object:
    if v is None:
        return ""
    if isinstance(v, bool):
        return str(v)
    if isinstance(v, float) and v.is_integer():
        return str(int(v))  # Excel stores 9876543210 as a number; keep it as digits
    if isinstance(v, (datetime, date)):
        return v
    return str(v).strip()


# ----------------------------------------------------------------------------------------------- reading
def _decode(content: bytes) -> str:
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        return content.decode("utf-16")
    if b"\x00" in content[:4096]:
        raise ImportFileError("This does not look like a CSV text file.")
    for enc in ("utf-8-sig", "cp1252"):  # Excel's "CSV" in India is often cp1252
        try:
            return content.decode(enc)
        except UnicodeError:
            continue
    return content.decode("latin-1")


def _read_csv(content: bytes) -> list[list[object]]:
    text = _decode(content)
    first = next((ln for ln in text.splitlines() if ln.strip()), "")
    delimiter = max((",", ";", "\t"), key=first.count) if first else ","
    try:
        return [[_cell(c) for c in row] for row in csv.reader(io.StringIO(text), delimiter=delimiter)]
    except csv.Error as e:
        raise ImportFileError(f"The CSV could not be read: {e}") from None


def _read_xlsx(content: bytes) -> list[list[object]]:
    try:
        zf = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile:
        raise ImportFileError("This is not a valid .xlsx file.") from None
    infos = zf.infolist()
    if len(infos) > 500 or sum(i.file_size for i in infos) > MAX_UNZIPPED_BYTES:
        raise ImportFileError("This Excel file is too large to read safely.")
    from openpyxl import load_workbook

    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)  # data_only: formulas are never run
    except Exception:  # noqa: BLE001 - openpyxl raises many kinds of errors on damaged files
        raise ImportFileError("This Excel file could not be read. Try saving it again as .xlsx or CSV.") from None
    try:
        rows: list[list[object]] = []
        for i, raw in enumerate(wb.worksheets[0].iter_rows(values_only=True)):
            if i >= MAX_RAW_ROWS:
                break
            rows.append([_cell(c) for c in raw])
        return rows
    finally:
        wb.close()


def read_table(filename: str, content: bytes) -> tuple[list[str], list[dict[str, object]]]:
    """Returns the column names and the rows (as dicts). Blank rows are dropped."""
    name = (filename or "").lower()
    if name.endswith(".csv"):
        raw = _read_csv(content)
    elif name.endswith(".xlsx"):
        raw = _read_xlsx(content)
    elif name.endswith(".xls"):
        raise ImportFileError("Old .xls files are not supported. In Excel choose Save As, then .xlsx or CSV.")
    else:
        raise ImportFileError("Please upload a .csv or .xlsx file.")

    raw = [r for r in raw if any(str(c).strip() for c in r)]
    if not raw:
        raise ImportFileError("The file is empty.")
    header_row = raw[0]
    columns = [(i, str(h).strip()) for i, h in enumerate(header_row) if str(h).strip()]
    if not columns:
        raise ImportFileError("The first row must contain column names.")
    if len(columns) > MAX_COLUMNS:
        raise ImportFileError(f"The file has more than {MAX_COLUMNS} columns.")
    names = [n for _, n in columns]
    dup = next((n for n in names if names.count(n) > 1), None)
    if dup:
        raise ImportFileError(f"Two columns are both named “{dup}”. Rename one and try again.")
    body = raw[1:]
    if not body:
        raise ImportFileError("The file has column names but no rows.")
    limit = get_settings().max_import_rows
    if len(body) > limit:
        raise ImportFileError(f"The file has {len(body)} rows. Import up to {limit} at a time: split the file and import it in parts.")
    rows = [{n: (r[i] if i < len(r) else "") for i, n in columns} for r in body]
    return names, rows


# ----------------------------------------------------------------------------------------------- mapping
def auto_mapping(headers: list[str]) -> dict[str, str | None]:
    normalized = {_norm_header(h): h for h in headers}
    out: dict[str, str | None] = {}
    for field_name in IMPORT_FIELDS:
        out[field_name] = next((normalized[a] for a in ALIASES[field_name] if a in normalized), None)
    return out


def clean_mapping(raw: dict | None, headers: list[str]) -> dict[str, str | None]:
    """A mapping chosen by the user. Unknown fields or columns are rejected, never ignored."""
    if raw is None:
        return auto_mapping(headers)
    out: dict[str, str | None] = {f: None for f in IMPORT_FIELDS}
    for key, col in raw.items():
        if key not in IMPORT_FIELDS:
            raise ImportFileError(f"“{key}” is not a lead field.")
        if col in (None, ""):
            continue
        if not isinstance(col, str) or col not in headers:
            raise ImportFileError(f"The column “{col}” is not in the file.")
        out[key] = col
    return out


# ----------------------------------------------------------------------------------------------- checking rows
@dataclass
class RowResult:
    row: int
    status: str  # ok | error | duplicate
    message: str | None
    values: dict[str, str | None]
    lead: dict | None = None  # the validated fields, ready for Lead(**...)


@dataclass
class _Seen:
    emails: dict[str, str] = field(default_factory=dict)  # email -> where it was first seen
    phones: dict[str, str] = field(default_factory=dict)


def _phone_key(phone: str | None) -> str | None:
    digits = re.sub(r"\D", "", phone or "")
    return digits[-10:] if len(digits) >= 7 else None


def _parse_date(v: object) -> datetime | None:
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    if isinstance(v, date):
        return datetime(v.year, v.month, v.day, tzinfo=timezone.utc)
    text = str(v).strip()
    if not text:
        return None
    try:
        d = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        pass
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    raise ValueError("Last contacted date not understood. Use DD/MM/YYYY or YYYY-MM-DD.")


def _show(v: object) -> str | None:
    if v in ("", None):
        return None
    return v.strftime("%Y-%m-%d") if isinstance(v, (datetime, date)) else str(v)[:120]


def _existing(db: Session, org: uuid.UUID) -> _Seen:
    seen = _Seen()
    for name, email, phone in db.execute(select(Lead.name, Lead.email, Lead.phone).where(Lead.organization_id == org)):
        if email:
            seen.emails.setdefault(email.lower(), f"existing lead “{name}”")
        k = _phone_key(phone)
        if k:
            seen.phones.setdefault(k, f"existing lead “{name}”")
    return seen


def analyze(db: Session, ctx: AuthContext, rows: list[dict[str, object]], mapping: dict[str, str | None]) -> list[RowResult]:
    org = ctx.organization_id
    members = {
        email.lower(): pid
        for pid, email in db.execute(
            select(Profile.id, Profile.email)
            .join(OrganizationMember, OrganizationMember.profile_id == Profile.id)
            .where(OrganizationMember.organization_id == org)
        )
    }
    seen = _existing(db, org)
    results: list[RowResult] = []
    for i, row in enumerate(rows):
        row_no = i + 2  # the header is row 1
        raw = {f: row.get(col) if col else None for f, col in mapping.items()}
        values = {f: _show(v) for f, v in raw.items()}
        payload: dict = {}
        try:
            for f in ("name", "email", "phone", "company", "city", "source"):
                v = raw[f]
                if v not in ("", None):
                    payload[f] = str(v)
            for f, allowed in (("status", LEAD_STATUS_VALUES), ("priority", LEAD_PRIORITY_VALUES)):
                v = str(raw[f] or "").strip().lower()
                if v:
                    if v not in allowed:
                        raise ValueError(f"{FIELD_LABELS[f]} must be one of: {', '.join(allowed)}.")
                    payload[f] = v
            owner = str(raw["assigned_email"] or "").strip().lower()
            if owner:
                if owner not in members:
                    raise ValueError(f"No team member has the email {owner}.")
                payload["assigned_to"] = members[owner]
            when = _parse_date(raw["last_contacted_at"]) if raw["last_contacted_at"] not in ("", None) else None
            if when and when > datetime.now(timezone.utc):
                raise ValueError("Last contacted date is in the future.")
            if when:
                payload["last_contacted_at"] = when
            lead = LeadCreate(**payload)
        except ValidationError as e:
            msg = "; ".join(f"{FIELD_LABELS.get(str(err['loc'][0]), str(err['loc'][0]))}: {err['msg']}" for err in e.errors())
            results.append(RowResult(row_no, "error", msg, values))
            continue
        except ValueError as e:
            results.append(RowResult(row_no, "error", str(e), values))
            continue

        fields = lead.model_dump()
        email = (fields.get("email") or "").lower() or None
        phone_key = _phone_key(fields.get("phone"))
        reason = f"Same email as {seen.emails[email]}" if email and email in seen.emails else (
            f"Same phone as {seen.phones[phone_key]}" if phone_key and phone_key in seen.phones else None
        )
        status = "duplicate" if reason else "ok"
        label = f"{fields['name']} (row {row_no})"
        if email:
            seen.emails.setdefault(email, f"an earlier row in this file: {label}")
        if phone_key:
            seen.phones.setdefault(phone_key, f"an earlier row in this file: {label}")
        results.append(RowResult(row_no, status, reason, values, fields))
    return results


# ----------------------------------------------------------------------------------------------- importing
def commit(db: Session, ctx: AuthContext, results: list[RowResult], on_duplicate: str) -> ImportResult:
    """Creates the leads. Imports never start workflows: a 1000-row file must not queue 1000 AI runs and approvals."""
    chosen = [r for r in results if r.status == "ok" or (r.status == "duplicate" and on_duplicate == "import")]
    if not chosen:
        raise ImportFileError("There is nothing to import: every row has a problem or is a duplicate.")
    settings = get_settings()
    have = db.scalar(select(func.count()).select_from(Lead).where(Lead.organization_id == ctx.organization_id)) or 0
    if have + len(chosen) > settings.max_leads_per_org:
        raise ImportFileError(f"This would take you past the limit of {settings.max_leads_per_org} leads. Delete some leads or import fewer.")

    ensure_room(db, ctx.organization_id, "leads", adding=len(chosen))  # the company's plan limit
    created: list[Lead] = []
    assigner = Assigner(db, ctx.organization_id)
    for r in chosen:
        lead = Lead(**r.lead, organization_id=ctx.organization_id)  # type: ignore[arg-type]
        finish_new_lead(db, ctx, lead, assigner)
        db.add(lead)
        created.append(lead)
    db.flush()
    for lead in created:
        log_activity(db, ctx, entity_type="lead", entity_id=lead.id, action="lead.created", details={"name": lead.name, "via": "import"})
    skipped = sum(1 for r in results if r.status == "duplicate") if on_duplicate == "skip" else 0
    failed = [r for r in results if r.status == "error"]
    log_activity(
        db, ctx, entity_type="lead", action="leads.imported",
        details={"count": len(created), "skipped_duplicates": skipped, "failed": len(failed)},
    )
    db.commit()
    return ImportResult(
        created=len(created),
        skipped_duplicates=skipped,
        failed=len(failed),
        problems=[to_out(r) for r in results if r.status != "ok"][:50],
    )


def to_out(r: RowResult) -> ImportRowOut:
    return ImportRowOut(row=r.row, status=r.status, message=r.message, values=r.values)  # type: ignore[arg-type]