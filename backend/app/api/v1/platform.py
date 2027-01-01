"""The platform console: what the operator of Nexora (not a company) can see and do.

Who: accounts promoted with `python -m app.cli platform-admin add EMAIL` that also have two-factor on. Everyone else
gets 404. Nothing here deletes a company or reads its data: the console shows counts. To look inside a company the
operator must open a SUPPORT SESSION: a stated reason, 30 minutes, read-only, every request logged, and the
company's owners are told. See services/support.py and core/security.create_support_token.
"""

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import PlatformContext, get_platform_admin
from app.core.security import create_support_token
from app.db.models import (
    ActivityLog,
    Document,
    Lead,
    Organization,
    OrganizationMember,
    PlatformAuditLog,
    Profile,
    SupportSession,
)
from app.db.session import get_db
from app.db.tenancy import bind_tenant
from app.schemas.platform import (
    AuditEntry,
    AuditList,
    CompanyDetail,
    CompanyList,
    CompanyRow,
    LimitInfo,
    OwnerRef,
    PlanUpdate,
    PlatformOverview,
    SuspendBody,
    ViewBody,
    ViewSession,
)
from app.services import plans
from app.services.notify import notify

router = APIRouter(prefix="/platform", tags=["platform"])

SUPPORT_MINUTES = 30


def audit(db: Session, pc: PlatformContext, action: str, org: Organization | None = None, *, session_id=None, details: dict | None = None) -> None:
    db.add(
        PlatformAuditLog(
            actor_id=pc.user.id, actor_email=pc.user.email,
            organization_id=org.id if org else None, organization_name=org.name if org else None,
            session_id=session_id, action=action, details=details,
        )
    )


def _company(db: Session, company_id: uuid.UUID) -> Organization:
    org = db.get(Organization, company_id)
    if org is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Company not found")
    return org


def _owners(db: Session, org_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[OwnerRef]]:
    rows = db.execute(
        select(OrganizationMember.organization_id, Profile.id, Profile.full_name, Profile.email)
        .join(Profile, Profile.id == OrganizationMember.profile_id)
        .where(OrganizationMember.organization_id.in_(org_ids), OrganizationMember.role == "owner")
        .order_by(OrganizationMember.created_at)
    ).all()
    out: dict[uuid.UUID, list[OwnerRef]] = {o: [] for o in org_ids}
    for oid, pid, name, email in rows:
        out[oid].append(OwnerRef(id=pid, full_name=name, email=email))
    return out


def _grouped(db: Session, model, org_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    return dict(
        db.execute(
            select(model.organization_id, func.count()).where(model.organization_id.in_(org_ids)).group_by(model.organization_id)
        ).all()
    )


def _audit_out(r: PlatformAuditLog) -> AuditEntry:
    return AuditEntry(
        id=r.id, created_at=r.created_at, actor_email=r.actor_email, action=r.action,
        organization_id=r.organization_id, organization_name=r.organization_name, details=r.details,
    )


# --------------------------------------------------------------------------------------------- overview
@router.get("/overview", response_model=PlatformOverview)
def overview(pc: PlatformContext = Depends(get_platform_admin), db: Session = Depends(get_db)) -> PlatformOverview:
    orgs = list(db.scalars(select(Organization)))
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=30)

    def aware(d):
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)

    by_plan: dict[str, int] = {}
    for o in orgs:
        by_plan[o.plan] = by_plan.get(o.plan, 0) + 1
    return PlatformOverview(
        companies=len(orgs),
        active=sum(o.status == "active" for o in orgs),
        suspended=sum(o.status == "suspended" for o in orgs),
        new_last_30_days=sum(aware(o.created_at) >= cutoff for o in orgs),
        members=db.scalar(select(func.count()).select_from(OrganizationMember)) or 0,
        leads=db.scalar(select(func.count()).select_from(Lead)) or 0,
        by_plan=by_plan,
        open_support_sessions=db.scalar(
            select(func.count()).select_from(SupportSession).where(SupportSession.ended_at.is_(None), SupportSession.expires_at > now)
        ) or 0,
    )


# --------------------------------------------------------------------------------------------- companies
@router.get("/companies", response_model=CompanyList)
def list_companies(
    q: str | None = Query(None, max_length=100),
    status_filter: str | None = Query(None, alias="status", pattern="^(active|suspended)$"),
    plan: str | None = Query(None, pattern="^(free|pro|enterprise)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    pc: PlatformContext = Depends(get_platform_admin),
    db: Session = Depends(get_db),
) -> CompanyList:
    where = []
    if q:
        like = f"%{q.strip().lower()}%"
        owner_orgs = select(OrganizationMember.organization_id).join(Profile, Profile.id == OrganizationMember.profile_id).where(
            OrganizationMember.role == "owner", func.lower(Profile.email).like(like)
        )
        where.append(or_(func.lower(Organization.name).like(like), Organization.id.in_(owner_orgs)))
    if status_filter:
        where.append(Organization.status == status_filter)
    if plan:
        where.append(Organization.plan == plan)
    total = db.scalar(select(func.count()).select_from(Organization).where(*where)) or 0
    orgs = list(
        db.scalars(select(Organization).where(*where).order_by(Organization.created_at.desc()).offset((page - 1) * page_size).limit(page_size))
    )
    ids = [o.id for o in orgs]
    if not ids:
        return CompanyList(items=[], total=total, page=page, page_size=page_size)
    owners = _owners(db, ids)
    members, leads, docs = _grouped(db, OrganizationMember, ids), _grouped(db, Lead, ids), _grouped(db, Document, ids)
    last = dict(
        db.execute(select(ActivityLog.organization_id, func.max(ActivityLog.created_at)).where(ActivityLog.organization_id.in_(ids)).group_by(ActivityLog.organization_id)).all()
    )
    items = [
        CompanyRow(
            id=o.id, name=o.name, status=o.status, plan=o.plan, created_at=o.created_at,
            owner=owners[o.id][0] if owners[o.id] else None,
            members=members.get(o.id, 0), leads=leads.get(o.id, 0), documents=docs.get(o.id, 0), last_activity=last.get(o.id),
        )
        for o in orgs
    ]
    return CompanyList(items=items, total=total, page=page, page_size=page_size)


def _detail(db: Session, org: Organization) -> CompanyDetail:
    last = db.scalar(select(func.max(ActivityLog.created_at)).where(ActivityLog.organization_id == org.id))
    recent = db.scalars(
        select(PlatformAuditLog).where(PlatformAuditLog.organization_id == org.id, PlatformAuditLog.action != "support.request")
        .order_by(PlatformAuditLog.created_at.desc()).limit(25)
    )
    usage = {
        r: LimitInfo(used=v["used"], limit=v["limit"], overridden=getattr(org, plans._OVERRIDE[r]) is not None)
        for r, v in plans.usage(db, org).items()
    }
    return CompanyDetail(
        id=org.id, name=org.name, status=org.status, suspended_at=org.suspended_at, suspended_reason=org.suspended_reason,
        plan=org.plan, plan_label=plans.PLANS.get(org.plan, plans.PLANS["free"]).label, created_at=org.created_at,
        owners=_owners(db, [org.id])[org.id], usage=usage, last_activity=last, recent_audit=[_audit_out(r) for r in recent],
    )


@router.get("/companies/{company_id}", response_model=CompanyDetail)
def company_detail(company_id: uuid.UUID, pc: PlatformContext = Depends(get_platform_admin), db: Session = Depends(get_db)) -> CompanyDetail:
    return _detail(db, _company(db, company_id))


@router.patch("/companies/{company_id}/plan", response_model=CompanyDetail)
def change_plan(company_id: uuid.UUID, body: PlanUpdate, pc: PlatformContext = Depends(get_platform_admin), db: Session = Depends(get_db)) -> CompanyDetail:
    org = _company(db, company_id)
    changes = body.model_dump(exclude_unset=True)
    if "plan" in changes and changes["plan"] is None:
        raise HTTPException(422, "plan cannot be empty")
    before = {k: getattr(org, k) for k in changes}
    for key, value in changes.items():
        setattr(org, key, value)
    audit(db, pc, "company.plan_changed", org, details={"from": before, "to": changes})
    db.commit()
    return _detail(db, org)


@router.post("/companies/{company_id}/suspend", response_model=CompanyDetail)
def suspend(company_id: uuid.UUID, body: SuspendBody, pc: PlatformContext = Depends(get_platform_admin), db: Session = Depends(get_db)) -> CompanyDetail:
    org = _company(db, company_id)
    if org.status == "suspended":
        raise HTTPException(status.HTTP_409_CONFLICT, "This company is already suspended")
    org.status = "suspended"
    org.suspended_at = datetime.now(timezone.utc)
    org.suspended_reason = body.reason
    audit(db, pc, "company.suspended", org, details={"reason": body.reason})
    db.commit()
    return _detail(db, org)


@router.post("/companies/{company_id}/unsuspend", response_model=CompanyDetail)
def unsuspend(company_id: uuid.UUID, pc: PlatformContext = Depends(get_platform_admin), db: Session = Depends(get_db)) -> CompanyDetail:
    org = _company(db, company_id)
    if org.status != "suspended":
        raise HTTPException(status.HTTP_409_CONFLICT, "This company is not suspended")
    org.status = "active"
    org.suspended_at = None
    org.suspended_reason = None
    audit(db, pc, "company.unsuspended", org)
    db.commit()
    return _detail(db, org)


# --------------------------------------------------------------------------------------------- support sessions
@router.post("/companies/{company_id}/view-sessions", response_model=ViewSession, status_code=status.HTTP_201_CREATED)
def start_view(company_id: uuid.UUID, body: ViewBody, pc: PlatformContext = Depends(get_platform_admin), db: Session = Depends(get_db)) -> ViewSession:
    """Opens a 30-minute, read-only look inside one company. The reason is kept, and the company's owners are told."""
    org = _company(db, company_id)
    now = datetime.now(timezone.utc)
    sess = SupportSession(admin_id=pc.user.id, organization_id=org.id, reason=body.reason, expires_at=now + timedelta(minutes=SUPPORT_MINUTES))
    db.add(sess)
    db.flush()
    audit(db, pc, "support.view_started", org, session_id=sess.id, details={"reason": body.reason, "minutes": SUPPORT_MINUTES})
    # The company can see this too: in its own activity log, and as a notification to its owners.
    bind_tenant(db, org.id)
    db.add(
        ActivityLog(
            organization_id=org.id, actor_id=pc.user.id, entity_type="support", entity_id=sess.id,
            action="support.view_started", details={"reason": body.reason, "minutes": SUPPORT_MINUTES},
        )
    )
    owner_ids = [o.id for o in _owners(db, [org.id])[org.id]]
    notify(
        db, org.id, owner_ids, kind="support.view", title="Nexora support opened a read-only view of your account",
        body=f"Reason: {body.reason}. It lasts {SUPPORT_MINUTES} minutes and cannot change anything.", link="/settings",
    )
    db.commit()
    token = create_support_token(str(pc.user.id), str(sess.id), sess.expires_at, pc.user.token_version)
    return ViewSession(session_id=sess.id, token=token, expires_at=sess.expires_at, organization_id=org.id, organization_name=org.name)


@router.post("/view-sessions/{session_id}/end", status_code=status.HTTP_204_NO_CONTENT)
def end_view(session_id: uuid.UUID, pc: PlatformContext = Depends(get_platform_admin), db: Session = Depends(get_db)) -> Response:
    sess = db.get(SupportSession, session_id)
    if sess is None or sess.admin_id != pc.user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
    if sess.ended_at is None:
        sess.ended_at = datetime.now(timezone.utc)
        org = db.get(Organization, sess.organization_id)
        audit(db, pc, "support.view_ended", org, session_id=sess.id)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --------------------------------------------------------------------------------------------- audit log
@router.get("/audit", response_model=AuditList)
def audit_log(
    company_id: uuid.UUID | None = None,
    action: str | None = Query(None, max_length=60),
    include_requests: bool = False,
    limit: int = Query(100, ge=1, le=500),
    pc: PlatformContext = Depends(get_platform_admin),
    db: Session = Depends(get_db),
) -> AuditList:
    where = []
    if company_id:
        where.append(PlatformAuditLog.organization_id == company_id)
    if action:
        where.append(PlatformAuditLog.action == action)
    elif not include_requests:  # one line per page view is noisy; ask for it when you need it
        where.append(PlatformAuditLog.action != "support.request")
    total = db.scalar(select(func.count()).select_from(PlatformAuditLog).where(*where)) or 0
    rows = db.scalars(select(PlatformAuditLog).where(*where).order_by(PlatformAuditLog.created_at.desc()).limit(limit))
    return AuditList(items=[_audit_out(r) for r in rows], total=total)