"""Finding duplicate leads and incomplete records, and merging duplicates safely.

Detection is plain rules, not an AI model: the same input always gives the same groups, nothing about a lead is
sent to an outside service, and every finding can be explained in one sentence ("same phone"). The AI would only
add guesses to something that should be certain.

Merging is the one risky step, so it is split in two: `plan_merge` only computes what WOULD happen (shown to the
person as a preview), and `apply_merge` does exactly that plan inside one database transaction.
"""

import hashlib
import re
import unicodedata
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.db.models import Base, Lead
from app.services.lead_import import _phone_key

MAX_SCAN = 5000  # leads examined per request: keeps the page fast on the free tier
MAX_GROUP_SHOWN = 10
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
FILL_FIELDS = ("email", "phone", "company", "city", "source", "assigned_to", "team_id")
STATUS_RANK = {"lost": 0, "new": 1, "contacted": 2, "qualified": 3, "won": 4}

ISSUES = {
    "no_contact": "No email or phone",
    "bad_email": "Email looks wrong",
    "bad_phone": "Phone looks wrong",
    "no_city": "No city",
    "no_company": "No company",
    "unassigned": "Not assigned to anyone",
}


# ---------- keys ----------
def email_key(email: str | None) -> str | None:
    e = (email or "").strip().lower()
    return e if EMAIL_RE.match(e) else None


def name_key(name: str | None) -> str | None:
    t = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().casefold()
    t = " ".join(re.sub(r"[^a-z0-9 ]", " ", t).split())
    return t if len(t) >= 3 else None


def text_key(value: str | None) -> str | None:
    return name_key(value)


# ---------- issues ----------
def issues_for(lead: Lead) -> list[str]:
    out: list[str] = []
    email, phone = (lead.email or "").strip(), (lead.phone or "").strip()
    if not email and not phone:
        out.append("no_contact")
    if email and email_key(email) is None:
        out.append("bad_email")
    if phone:
        digits = re.sub(r"\D", "", phone)
        if not 7 <= len(digits) <= 15:
            out.append("bad_phone")
    if not (lead.city or "").strip():
        out.append("no_city")
    if not (lead.company or "").strip():
        out.append("no_company")
    if lead.assigned_to is None:
        out.append("unassigned")
    return out


def completeness(lead: Lead) -> int:
    return sum(1 for f in ("name", "email", "phone", "company", "city", "source", "assigned_to", "last_contacted_at") if getattr(lead, f))


# ---------- duplicates ----------
@dataclass
class DupGroup:
    id: str
    confidence: str  # high = same email or phone; medium = same name and company or city
    reasons: list[str]
    leads: list[Lead]
    suggested_keep: uuid.UUID
    extra: int = 0  # members not shown because the group is large


def _suggest_keep(leads: list[Lead]) -> Lead:
    """The record most worth keeping: furthest along, then most complete, then oldest (it has the longest history)."""
    return max(leads, key=lambda l: (STATUS_RANK.get(l.status, 0), completeness(l), -l.created_at.timestamp()))


def find_duplicates(leads: list[Lead]) -> list[DupGroup]:
    parent: dict[uuid.UUID, uuid.UUID] = {l.id: l.id for l in leads}

    def find(x: uuid.UUID) -> uuid.UUID:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: uuid.UUID, b: uuid.UUID) -> None:
        parent[find(a)] = find(b)

    buckets: dict[tuple[str, str], list[Lead]] = defaultdict(list)
    for l in leads:
        if k := email_key(l.email):
            buckets[("Same email", k)].append(l)
        if k := _phone_key(l.phone):
            buckets[("Same phone number", k)].append(l)
        n = name_key(l.name)
        if n and (c := text_key(l.company)):
            buckets[("Same name and company", f"{n}|{c}")].append(l)
        if n and (c := text_key(l.city)):
            buckets[("Same name and city", f"{n}|{c}")].append(l)

    reasons: dict[uuid.UUID, set[str]] = defaultdict(set)
    for (why, _), members in buckets.items():
        if len(members) < 2:
            continue
        for m in members[1:]:
            union(members[0].id, m.id)
        for m in members:
            reasons[m.id].add(why)

    groups: dict[uuid.UUID, list[Lead]] = defaultdict(list)
    for l in leads:
        if l.id in reasons:
            groups[find(l.id)].append(l)

    out: list[DupGroup] = []
    for members in groups.values():
        if len(members) < 2:
            continue
        members.sort(key=lambda l: l.created_at)
        why = sorted({r for l in members for r in reasons[l.id]})
        strong = any(r in ("Same email", "Same phone number") for r in why)
        keep = _suggest_keep(members)
        out.append(DupGroup(
            id=hashlib.sha1("".join(sorted(str(l.id) for l in members)).encode()).hexdigest()[:16],
            confidence="high" if strong else "medium", reasons=why, leads=members[:MAX_GROUP_SHOWN],
            suggested_keep=keep.id, extra=max(0, len(members) - MAX_GROUP_SHOWN),
        ))
    out.sort(key=lambda g: (g.confidence != "high", -len(g.leads), g.id))
    return out


# ---------- merging ----------
def lead_references() -> list[tuple[str, str]]:
    """Every (table, column) that points at a lead, discovered from the models so a table added later is never
    forgotten. A test checks that each of these is handled."""
    refs = []
    for table in Base.metadata.sorted_tables:
        for fk in table.foreign_keys:
            if fk.column.table.name == "leads" and table.name != "leads":
                refs.append((table.name, fk.parent.name))
    return sorted(refs)


@dataclass
class MergePlan:
    keep: Lead
    merge: list[Lead]
    fills: dict[str, object] = field(default_factory=dict)  # field -> value the kept lead gains
    fill_sources: dict[str, str] = field(default_factory=dict)  # field -> name of the lead it came from
    conflicts: list[dict] = field(default_factory=list)  # both had a different value; the kept lead's is kept
    custom_fills: dict[str, object] = field(default_factory=dict)
    last_contacted_at: datetime | None = None
    moves: dict[str, int] = field(default_factory=dict)  # table -> number of records that will move


def plan_merge(db: Session, org_id: uuid.UUID, keep: Lead, merge: list[Lead]) -> MergePlan:
    plan = MergePlan(keep=keep, merge=merge)
    for f in FILL_FIELDS:
        have = getattr(keep, f)
        if have not in (None, ""):
            for m in merge:
                other = getattr(m, f)
                if other not in (None, "") and str(other).strip().lower() != str(have).strip().lower():
                    plan.conflicts.append({"field": f, "kept": str(have), "dropped": str(other), "from": m.name})
            continue
        for m in merge:
            other = getattr(m, f)
            if other not in (None, ""):
                plan.fills[f] = other
                plan.fill_sources[f] = m.name
                break
    custom = dict(keep.custom_data or {})
    for m in merge:
        for k, v in (m.custom_data or {}).items():
            if v not in (None, "", []) and custom.get(k) in (None, "", []):
                custom[k] = v
                plan.custom_fills[k] = v
    dates = [d for d in [keep.last_contacted_at, *(m.last_contacted_at for m in merge)] if d]
    latest = max(dates) if dates else None
    if latest and latest != keep.last_contacted_at:
        plan.last_contacted_at = latest
    ids = [m.id for m in merge]
    for table, column in lead_references():
        t = Base.metadata.tables[table]
        n = db.scalar(select(func.count()).select_from(t).where(t.c[column].in_(ids), t.c.organization_id == org_id)) or 0
        if n:
            plan.moves[table] = n
    return plan


def apply_merge(db: Session, org_id: uuid.UUID, plan: MergePlan) -> None:
    """Moves every record from the duplicates onto the kept lead, fills its gaps, then deletes the duplicates.
    The caller commits, so either all of it happens or none of it does."""
    ids = [m.id for m in plan.merge]
    for table, column in lead_references():
        t = Base.metadata.tables[table]
        db.execute(update(t).where(t.c[column].in_(ids), t.c.organization_id == org_id).values({column: plan.keep.id}))
    for f, v in plan.fills.items():
        setattr(plan.keep, f, v)
    if plan.custom_fills:
        plan.keep.custom_data = {**(plan.keep.custom_data or {}), **plan.custom_fills}
    if plan.last_contacted_at:
        plan.keep.last_contacted_at = plan.last_contacted_at
    db.flush()
    db.execute(delete(Lead).where(Lead.id.in_(ids), Lead.organization_id == org_id))


def load_scope(db: Session, conditions: list, org_id: uuid.UUID) -> list[Lead]:
    return list(db.scalars(select(Lead).where(Lead.organization_id == org_id, *conditions).order_by(Lead.created_at).limit(MAX_SCAN)))