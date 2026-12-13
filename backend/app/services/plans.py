"""Plans and limits. A company is on a plan (free / pro / enterprise); the platform operator can also override a
single limit for one company. Checked in the backend wherever something is added, never only in the UI.

Free-tier numbers are deliberately generous for a demo: they exist to show the mechanism, not to sell anything."""

from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Document, Invitation, Lead, Organization, OrganizationMember


@dataclass(frozen=True)
class PlanSpec:
    label: str
    members: int | None
    leads: int | None
    documents: int | None


PLANS: dict[str, PlanSpec] = {
    "free": PlanSpec("Free", 10, 1_000, 25),
    "pro": PlanSpec("Pro", 50, 25_000, 500),
    "enterprise": PlanSpec("Enterprise", None, None, None),  # None = no limit
}
RESOURCES = ("members", "leads", "documents")
_OVERRIDE = {"members": "member_limit", "leads": "lead_limit", "documents": "document_limit"}
_NOUN = {"members": "people", "leads": "leads", "documents": "documents"}


def limit_for(org: Organization, resource: str) -> int | None:
    override = getattr(org, _OVERRIDE[resource])
    if override is not None:
        return override
    return getattr(PLANS.get(org.plan, PLANS["free"]), resource)


def count(db: Session, org_id, resource: str) -> int:
    model = {"members": OrganizationMember, "leads": Lead, "documents": Document}[resource]
    return db.scalar(select(func.count()).select_from(model).where(model.organization_id == org_id)) or 0


def usage(db: Session, org: Organization) -> dict[str, dict]:
    return {r: {"used": count(db, org.id, r), "limit": limit_for(org, r)} for r in RESOURCES}


def ensure_room(db: Session, org_id, resource: str, adding: int = 1) -> None:
    """Raises 402 when adding `adding` more would go over the company's limit."""
    org = db.get(Organization, org_id)
    if org is None:
        return
    limit = limit_for(org, resource)
    if limit is None:
        return
    used = count(db, org_id, resource)
    if resource == "members":  # an unused invitation holds a seat too
        used += db.scalar(
            select(func.count()).select_from(Invitation).where(
                Invitation.organization_id == org_id, Invitation.accepted_at.is_(None), Invitation.revoked_at.is_(None)
            )
        ) or 0
    if used + adding > limit:
        raise HTTPException(
            402,
            f"Your {PLANS.get(org.plan, PLANS['free']).label} plan allows up to {limit:,} {_NOUN[resource]}. "
            "Ask your company owner to contact Nexora to raise the limit.",
        )