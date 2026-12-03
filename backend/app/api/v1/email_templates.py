"""Reusable message templates. Everyone in the organization can use and add them; people change their own,
and managers can change or remove any."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.agent.service import _org_name
from app.api.deps import ROLE_RANK, AuthContext, get_auth_context, log_activity
from app.core.ratelimit import rate_limit
from app.db.models import EmailTemplate, Lead, Profile
from app.db.session import get_db
from app.schemas.template import (
    PLACEHOLDERS, WHATSAPP_MAX, RenderRequest, Rendered, TemplateCreate, TemplateMeta, TemplateOut, TemplateUpdate,
)
from app.services import templates as svc

router = APIRouter(prefix="/email-templates", tags=["templates"])

MAX_TEMPLATES = 50


def _is_manager(ctx: AuthContext) -> bool:
    return ROLE_RANK[ctx.role] >= ROLE_RANK["manager"]


def get_template(db: Session, ctx: AuthContext, template_id: uuid.UUID) -> EmailTemplate:
    t = db.scalar(select(EmailTemplate).where(EmailTemplate.id == template_id, EmailTemplate.organization_id == ctx.organization_id))
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Template not found")
    return t


def _out(db: Session, ctx: AuthContext, t: EmailTemplate, names: dict | None = None) -> TemplateOut:
    out = TemplateOut.model_validate(t)
    if t.created_by:
        if names is None:
            names = {}
        if t.created_by not in names:
            names[t.created_by] = db.scalar(select(Profile.full_name).where(Profile.id == t.created_by))
        out.author_name = names[t.created_by]
    out.can_edit = t.created_by == ctx.user.id or _is_manager(ctx)
    return out


def _name_taken(db: Session, ctx: AuthContext, name: str, except_id: uuid.UUID | None = None) -> bool:
    q = select(EmailTemplate.id).where(EmailTemplate.organization_id == ctx.organization_id, func.lower(EmailTemplate.name) == name.lower())
    if except_id:
        q = q.where(EmailTemplate.id != except_id)
    return db.scalar(q) is not None


@router.get("/meta", response_model=TemplateMeta)
def meta(_: AuthContext = Depends(get_auth_context)) -> TemplateMeta:
    return TemplateMeta(placeholders=PLACEHOLDERS, whatsapp_max=WHATSAPP_MAX)


@router.get("", response_model=list[TemplateOut])
def list_templates(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> list[TemplateOut]:
    rows = db.scalars(select(EmailTemplate).where(EmailTemplate.organization_id == ctx.organization_id).order_by(func.lower(EmailTemplate.name))).all()
    names: dict = {}
    return [_out(db, ctx, t, names) for t in rows]


@router.post("", response_model=TemplateOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(rate_limit("template", 30))])
def create_template(body: TemplateCreate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> TemplateOut:
    if db.query(EmailTemplate).filter(EmailTemplate.organization_id == ctx.organization_id).count() >= MAX_TEMPLATES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"An organization can have up to {MAX_TEMPLATES} templates.")
    if _name_taken(db, ctx, body.name):
        raise HTTPException(status.HTTP_409_CONFLICT, "A template with that name already exists.")
    t = EmailTemplate(organization_id=ctx.organization_id, created_by=ctx.user.id, **body.model_dump())
    db.add(t)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A template with that name already exists.")
    log_activity(db, ctx, entity_type="template", entity_id=t.id, action="template.created", details={"kind": t.kind})
    db.commit()
    db.refresh(t)
    return _out(db, ctx, t)


def _own_or_manager(ctx: AuthContext, t: EmailTemplate) -> None:
    if t.created_by != ctx.user.id and not _is_manager(ctx):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change your own templates")


@router.put("/{template_id}", response_model=TemplateOut)
def update_template(template_id: uuid.UUID, body: TemplateUpdate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> TemplateOut:
    t = get_template(db, ctx, template_id)
    _own_or_manager(ctx, t)
    if _name_taken(db, ctx, body.name, t.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "A template with that name already exists.")
    for k, v in body.model_dump().items():
        setattr(t, k, v)
    db.commit()
    db.refresh(t)
    return _out(db, ctx, t)


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(template_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    t = get_template(db, ctx, template_id)
    _own_or_manager(ctx, t)
    db.delete(t)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def render_for_lead(db: Session, ctx: AuthContext, t: EmailTemplate, lead: Lead) -> Rendered:
    values, missing_all = svc.values_for(lead, my_name=ctx.user.full_name, org_name=_org_name(db, ctx))
    subject, used_s = svc.render(t.subject, values)
    body, used_b = svc.render(t.body, values)
    used = used_s | used_b
    return Rendered(
        subject=subject[:200], body=body[:5000], to_email=lead.email, phone=lead.phone,
        missing=[m for m in missing_all if m in used],  # only warn about details this template actually uses
    )


@router.post("/{template_id}/render", response_model=Rendered)
def render_template(template_id: uuid.UUID, body: RenderRequest, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Rendered:
    t = get_template(db, ctx, template_id)
    lead = db.scalar(select(Lead).where(Lead.id == body.lead_id, Lead.organization_id == ctx.organization_id))
    if lead is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
    return render_for_lead(db, ctx, t, lead)