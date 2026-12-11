"""Managing public lead forms (managers and above)."""

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, log_activity, require_permission
from app.db.models import Lead, LeadForm, OrganizationMember
from app.db.session import get_db
from app.schemas.lead_form import LeadFormCreate, LeadFormOut, LeadFormUpdate
from app.services.public_forms import MAX_FORMS_PER_ORG, new_slug

router = APIRouter(prefix="/lead-forms", tags=["lead forms"])


def _check_assignee(db: Session, ctx: AuthContext, assignee: uuid.UUID | None) -> None:
    if assignee is None:
        return
    ok = db.scalar(
        select(OrganizationMember.id).where(
            OrganizationMember.profile_id == assignee, OrganizationMember.organization_id == ctx.organization_id
        )
    )
    if ok is None:
        raise HTTPException(422, "Assignee is not in your organization")


def _get(db: Session, ctx: AuthContext, form_id: uuid.UUID) -> LeadForm:
    form = db.scalar(select(LeadForm).where(LeadForm.id == form_id, LeadForm.organization_id == ctx.organization_id))
    if form is None:
        raise HTTPException(404, "Form not found")
    return form


def _out(db: Session, form: LeadForm) -> LeadFormOut:
    start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    total = db.scalar(select(func.count()).select_from(Lead).where(Lead.form_id == form.id)) or 0
    today = db.scalar(select(func.count()).select_from(Lead).where(Lead.form_id == form.id, Lead.created_at >= start)) or 0
    out = LeadFormOut.model_validate(form)
    out.leads_total, out.leads_today = total, today
    return out


@router.get("", response_model=list[LeadFormOut])
def list_forms(ctx: AuthContext = Depends(require_permission("forms.manage")), db: Session = Depends(get_db)):
    forms = db.scalars(select(LeadForm).where(LeadForm.organization_id == ctx.organization_id).order_by(LeadForm.created_at)).all()
    return [_out(db, f) for f in forms]


@router.post("", response_model=LeadFormOut, status_code=201)
def create_form(body: LeadFormCreate, ctx: AuthContext = Depends(require_permission("forms.manage")), db: Session = Depends(get_db)):
    have = db.scalar(select(func.count()).select_from(LeadForm).where(LeadForm.organization_id == ctx.organization_id)) or 0
    if have >= MAX_FORMS_PER_ORG:
        raise HTTPException(409, f"You can have up to {MAX_FORMS_PER_ORG} forms. Delete one first.")
    _check_assignee(db, ctx, body.assigned_to)
    form = LeadForm(**body.model_dump(), organization_id=ctx.organization_id, slug=new_slug(), created_by=ctx.user.id)
    db.add(form)
    db.flush()
    log_activity(db, ctx, entity_type="lead_form", entity_id=form.id, action="lead_form.created", details={"name": form.name})
    db.commit()
    db.refresh(form)
    return _out(db, form)


@router.patch("/{form_id}", response_model=LeadFormOut)
def update_form(form_id: uuid.UUID, body: LeadFormUpdate, ctx: AuthContext = Depends(require_permission("forms.manage")), db: Session = Depends(get_db)):
    form = _get(db, ctx, form_id)
    data = body.model_dump(exclude_unset=True)
    for required in ("name", "title", "success_message", "default_priority", "is_active"):
        if required in data and data[required] is None:
            raise HTTPException(422, f"{required} can't be empty")
    if "assigned_to" in data:
        _check_assignee(db, ctx, data["assigned_to"])
    for k, v in data.items():
        setattr(form, k, v)
    log_activity(db, ctx, entity_type="lead_form", entity_id=form.id, action="lead_form.updated", details={"name": form.name})
    db.commit()
    db.refresh(form)
    return _out(db, form)


@router.post("/{form_id}/rotate", response_model=LeadFormOut)
def rotate_link(form_id: uuid.UUID, ctx: AuthContext = Depends(require_permission("forms.manage")), db: Session = Depends(get_db)):
    """Makes a new link; the old one stops working at once (use it if a link ends up somewhere it shouldn't)."""
    form = _get(db, ctx, form_id)
    form.slug = new_slug()
    log_activity(db, ctx, entity_type="lead_form", entity_id=form.id, action="lead_form.rotated", details={"name": form.name})
    db.commit()
    db.refresh(form)
    return _out(db, form)


@router.delete("/{form_id}", status_code=204)
def delete_form(form_id: uuid.UUID, ctx: AuthContext = Depends(require_permission("forms.manage")), db: Session = Depends(get_db)):
    form = _get(db, ctx, form_id)
    db.execute(update(Lead).where(Lead.form_id == form.id).values(form_id=None))  # explicit, so SQLite behaves like Postgres
    log_activity(db, ctx, entity_type="lead_form", action="lead_form.deleted", details={"name": form.name})
    db.delete(form)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)