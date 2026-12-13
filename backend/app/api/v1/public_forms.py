"""The public side of lead forms. NO login: anyone with the link can call these two endpoints, so every
step assumes a hostile caller. See services/public_forms.py for the helpers."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.services.assignment import Assigner
from app.services.plans import ensure_room
from app.core.config import get_settings
from app.core.ratelimit import client_ip, limiter, too_many
from app.db.models import ActivityLog, Lead, LeadForm, LeadNote, Organization
from app.db.session import get_db
from app.db.tenancy import bind_public_slug, bind_tenant
from app.schemas.lead_form import PublicForm, PublicResult, PublicSubmit
from app.services.notify import members_with_permission, notify
from app.services.public_forms import DAILY_CAP_PER_FORM, check_token, clean_phone, clean_text, make_token

router = APIRouter(prefix="/public/forms", tags=["public forms"])
NOT_FOUND = HTTPException(404, "This form isn't available.")


def _find(db: Session, slug: str) -> LeadForm:
    if not 20 <= len(slug) <= 64:
        raise NOT_FOUND
    bind_public_slug(db, slug)
    form = db.scalar(select(LeadForm).where(LeadForm.slug == slug, LeadForm.is_active.is_(True)))
    if form is None:
        raise NOT_FOUND
    bind_tenant(db, form.organization_id)  # from here on, only this form's organization is visible
    org = db.get(Organization, form.organization_id)
    if org is None or org.status == "suspended":
        raise NOT_FOUND  # a suspended company's forms look switched off
    return form


def _limit(request: Request, name: str, key: str, limit: int, window: int) -> None:
    if not get_settings().rate_limit_enabled:
        return
    retry = limiter.hit(f"{name}:{key}:{client_ip(request)}", limit, window)
    if retry:
        raise too_many(retry)


@router.get("/{slug}", response_model=PublicForm)
def get_form(slug: str, request: Request, db: Session = Depends(get_db)):
    _limit(request, "pform-view", slug[:12], 60, 60)
    form = _find(db, slug)
    org = db.get(Organization, form.organization_id)
    return PublicForm(
        title=form.title, description=form.description, organization_name=org.name if org else "",
        ask_phone=form.ask_phone, ask_company=form.ask_company, ask_city=form.ask_city, ask_message=form.ask_message,
        token=make_token(slug),
    )


@router.post("/{slug}/submit", response_model=PublicResult)
def submit(slug: str, body: PublicSubmit, request: Request, db: Session = Depends(get_db)):
    _limit(request, "pform-sub", slug[:12], 5, 600)
    _limit(request, "pform-sub-hour", "all", 20, 3600)
    form = _find(db, slug)
    done = PublicResult(message=form.success_message)  # the same answer for every non-error outcome

    # Bots: a filled honeypot or an instant submission gets a fake success and nothing is saved.
    if body.website:
        return done
    verdict = check_token(slug, body.token)
    if verdict == "too_fast":
        return done
    if verdict == "expired":
        raise HTTPException(400, "This page has been open too long. Please reload it and try again.")
    if verdict != "ok":
        raise HTTPException(400, "Something went wrong. Please reload the page and try again.")

    name = clean_text(body.name)
    email = str(body.email).lower() if body.email else None
    phone = clean_phone(body.phone) if form.ask_phone else None
    if body.phone and form.ask_phone and phone is None:
        raise HTTPException(422, "Please enter a valid phone number.")
    if not name:
        raise HTTPException(422, "Please enter your name.")
    if not email and not phone:
        raise HTTPException(422, "Please give an email address" + (" or phone number." if form.ask_phone else "."))
    company = clean_text(body.company) if form.ask_company else None
    city = clean_text(body.city) if form.ask_city else None
    message = clean_text(body.message, multiline=True) if form.ask_message else None

    start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    today = db.scalar(select(func.count()).select_from(Lead).where(Lead.form_id == form.id, Lead.created_at >= start)) or 0
    if today >= DAILY_CAP_PER_FORM:
        raise HTTPException(429, "This form is receiving a lot of submissions right now. Please try again tomorrow.")

    existing = None
    if email:
        existing = db.scalar(select(Lead).where(Lead.organization_id == form.organization_id, func.lower(Lead.email) == email))
    if existing is None and phone:
        existing = db.scalar(select(Lead).where(Lead.organization_id == form.organization_id, Lead.phone == phone))
    managers = members_with_permission(db, form.organization_id, "forms.manage")
    notify_ids = [form.assigned_to] if form.assigned_to else managers

    if existing is not None:  # a repeat submission adds a note instead of a duplicate lead; the visitor can't tell
        if message:
            db.add(LeadNote(organization_id=form.organization_id, lead_id=existing.id, author_id=None, body=f"Submitted the “{form.name}” form again: {message}"[:2000], mentions=[]))
        notify(db, form.organization_id, [existing.assigned_to] if existing.assigned_to else managers, kind="lead_form", title="Returning lead filled a form", body=existing.name, link=f"/leads/{existing.id}", entity_type="lead", entity_id=existing.id)
        db.commit()
        return done

    total = db.scalar(select(func.count()).select_from(Lead).where(Lead.organization_id == form.organization_id)) or 0
    if total >= get_settings().max_leads_per_org:
        raise HTTPException(503, "This form isn't accepting submissions right now.")
    try:
        ensure_room(db, form.organization_id, "leads")
    except HTTPException:  # the company's plan is full; the visitor is told nothing about plans
        raise HTTPException(503, "This form isn't accepting submissions right now.") from None

    lead = Lead(
        organization_id=form.organization_id, name=name, email=email, phone=phone, company=company, city=city,
        source=f"Web form: {form.name}"[:80], status="new", priority=form.default_priority, assigned_to=form.assigned_to, form_id=form.id,
    )
    if lead.assigned_to is None:
        Assigner(db, form.organization_id).assign(lead)  # "Delhi leads go to the Delhi team"
    db.add(lead)
    db.flush()
    if message:
        db.add(LeadNote(organization_id=form.organization_id, lead_id=lead.id, author_id=None, body=message, mentions=[]))
    db.add(ActivityLog(organization_id=form.organization_id, actor_id=None, entity_type="lead", entity_id=lead.id, action="lead.created", details={"name": lead.name, "via": "web form"}))
    notify(db, form.organization_id, notify_ids, kind="lead_form", title="New lead from a web form", body=f"{lead.name} · {form.name}", link=f"/leads/{lead.id}", entity_type="lead", entity_id=lead.id)
    db.commit()  # workflows that need a signed-in user are deliberately not triggered here
    return done