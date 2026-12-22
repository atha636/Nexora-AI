"""Data quality: duplicate leads, incomplete records, and a safe two-step merge (preview, then confirm).

Everything is limited to the leads the caller may see, so a team member never learns about leads outside their
own scope. Merging deletes records, so it needs the same permission as deleting leads."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_permission
from app.db.models import Lead
from app.db.session import get_db
from app.schemas.data_quality import (
    DupGroupOut,
    DupLead,
    DupList,
    IssueLead,
    IssueList,
    MergePreview,
    MergeRequest,
    MergeResult,
    QualitySummary,
)
from app.services.access import lead_conditions
from app.services.data_quality import (
    ISSUES,
    MAX_SCAN,
    DupGroup,
    apply_merge,
    completeness,
    find_duplicates,
    issues_for,
    load_scope,
    plan_merge,
)
from app.services.task_reminders import aware

router = APIRouter(prefix="/data-quality", tags=["data-quality"])


def _scope(db: Session, ctx: AuthContext) -> list[Lead]:
    return load_scope(db, lead_conditions(db, ctx), ctx.organization_id)


def _group_out(g: DupGroup) -> DupGroupOut:
    return DupGroupOut(
        id=g.id, confidence=g.confidence, reasons=g.reasons, suggested_keep_id=g.suggested_keep, hidden_members=g.extra,
        leads=[
            DupLead(id=l.id, name=l.name, email=l.email, phone=l.phone, company=l.company, city=l.city, status=l.status,
                    created_at=aware(l.created_at), completeness=completeness(l))
            for l in g.leads
        ],
    )


@router.get("/summary", response_model=QualitySummary)
def summary(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QualitySummary:
    leads = _scope(db, ctx)
    counts = {k: 0 for k in ISSUES}
    clean = 0
    for l in leads:
        found = issues_for(l)
        for k in found:
            counts[k] += 1
        clean += 0 if found else 1
    groups = find_duplicates(leads)
    return QualitySummary(
        total_leads=len(leads), clean_leads=clean, score_pct=round(100 * clean / len(leads), 1) if leads else 100.0,
        issue_counts=counts, issue_labels=ISSUES, duplicate_groups=len(groups),
        duplicate_leads=sum(len(g.leads) + g.extra for g in groups), scanned_limit_hit=len(leads) >= MAX_SCAN,
    )


@router.get("/issues", response_model=IssueList)
def issues(
    kind: str = Query(..., pattern="^(" + "|".join(ISSUES) + ")$"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0, le=MAX_SCAN),
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> IssueList:
    rows = [(l, issues_for(l)) for l in _scope(db, ctx)]
    hit = [(l, f) for l, f in rows if kind in f]
    return IssueList(
        total=len(hit),
        items=[IssueLead(id=l.id, name=l.name, email=l.email, phone=l.phone, issues=f) for l, f in hit[offset : offset + limit]],
    )


@router.get("/duplicates", response_model=DupList)
def duplicates(
    limit: int = Query(25, ge=1, le=100), ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> DupList:
    groups = find_duplicates(_scope(db, ctx))
    return DupList(total=len(groups), items=[_group_out(g) for g in groups[:limit]])


def _load_merge(db: Session, ctx: AuthContext, body: MergeRequest) -> tuple[Lead, list[Lead]]:
    ids = list(dict.fromkeys(body.merge_ids))
    if body.keep_id in ids:
        raise HTTPException(422, "The lead you keep cannot also be merged away.")
    wanted = [body.keep_id, *ids]
    found = {l.id: l for l in db.scalars(select(Lead).where(Lead.id.in_(wanted), Lead.organization_id == ctx.organization_id, *lead_conditions(db, ctx)))}
    if len(found) != len(wanted):  # a lead from another company or outside this person's scope looks the same as a missing one
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
    return found[body.keep_id], [found[i] for i in ids]


def _preview(plan) -> MergePreview:
    return MergePreview(
        keep_id=plan.keep.id, keep_name=plan.keep.name, merging=[m.name for m in plan.merge],
        fills={k: str(v) for k, v in plan.fills.items()}, fill_sources=plan.fill_sources, conflicts=plan.conflicts,
        custom_fills=sorted(plan.custom_fills), last_contacted_changes=plan.last_contacted_at is not None, moves=plan.moves,
    )


@router.post("/merge/preview", response_model=MergePreview)
def merge_preview(
    body: MergeRequest, ctx: AuthContext = Depends(require_permission("leads.delete")), db: Session = Depends(get_db)
) -> MergePreview:
    """Shows exactly what a merge would do. Changes nothing."""
    keep, merge = _load_merge(db, ctx, body)
    return _preview(plan_merge(db, ctx.organization_id, keep, merge))


@router.post("/merge", response_model=MergeResult)
def merge(
    body: MergeRequest, ctx: AuthContext = Depends(require_permission("leads.delete")), db: Session = Depends(get_db)
) -> MergeResult:
    keep, merge_leads = _load_merge(db, ctx, body)
    plan = plan_merge(db, ctx.organization_id, keep, merge_leads)
    apply_merge(db, ctx.organization_id, plan)
    # Names and counts only: emails and phone numbers of the removed leads are not copied into the audit log.
    log_activity(
        db, ctx, entity_type="lead", entity_id=keep.id, action="lead.merged",
        details={"merged_names": [m.name for m in merge_leads], "moved": plan.moves},
    )
    db.commit()
    return MergeResult(keep_id=keep.id, merged=len(merge_leads), moved=plan.moves)