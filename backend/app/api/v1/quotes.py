"""Quotes and invoices.

A quote goes draft -> sent -> accepted or declined. Accepting can record the sale, so revenue is never typed twice.
An accepted quote can be turned into an invoice and later marked paid. Nothing here emails anyone: people print or
save the page as a PDF and send it themselves.

Who sees a quote: whoever can see its lead. If the lead has since been deleted, its author and people who see all leads.
Every change of status is a conditional UPDATE, so two clicks (or two people) cannot both win.
"""

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_permission
from app.core.ratelimit import rate_limit
from app.db.models import Lead, OrganizationMember, Quote
from app.db.session import get_db
from app.schemas.quote import (
    AcceptRequest,
    InvoiceRequest,
    QuoteCreate,
    QuoteDefaults,
    QuoteItemOut,
    QuoteList,
    QuoteOut,
    QuoteWrite,
)
from app.services.access import get_visible_lead, lead_conditions, visible_lead
from app.services.quotes import line_amount, totals
from app.services.sales import add_sale
from app.services.task_reminders import aware

router = APIRouter(prefix="/quotes", tags=["quotes"])

LIST_LIMIT = 200
Show = Literal["draft", "sent", "accepted", "declined", "unpaid", "paid"]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _out(q: Quote) -> QuoteOut:
    def when(v):
        return aware(v) if v else None

    items = [
        QuoteItemOut(
            description=i["description"],
            quantity=float(i["quantity"]),
            unit_price=float(i["unit_price"]),
            amount=float(line_amount(Decimal(i["quantity"]), Decimal(i["unit_price"]))),
        )
        for i in q.items
    ]
    return QuoteOut(
        id=q.id,
        number=f"Q-{q.seq:04d}",
        invoice_number=f"INV-{q.invoice_seq:04d}" if q.invoice_seq else None,
        status=q.status,
        title=q.title,
        lead_id=q.lead_id,
        customer_name=q.customer_name,
        customer_company=q.customer_company,
        customer_email=q.customer_email,
        seller_details=q.seller_details,
        notes=q.notes,
        items=items,
        tax_percent=float(q.tax_percent),
        subtotal=float(q.subtotal),
        tax=float(q.tax),
        total=float(q.total),
        valid_until=q.valid_until,
        due_date=q.due_date,
        overdue=bool(q.invoice_seq and not q.paid_at and q.due_date and q.due_date < date.today()),
        sale_recorded=q.sale_id is not None,
        accepted_at=when(q.accepted_at),
        invoiced_at=when(q.invoiced_at),
        paid_at=when(q.paid_at),
        created_at=aware(q.created_at),
    )


def _visible(db: Session, ctx: AuthContext) -> list:
    """SQL conditions for the quotes this person may see."""
    conditions = [Quote.organization_id == ctx.organization_id]
    if limits := lead_conditions(db, ctx):
        leads = select(Lead.id).where(Lead.organization_id == ctx.organization_id, *limits)
        conditions.append(or_(Quote.lead_id.in_(leads), and_(Quote.lead_id.is_(None), Quote.created_by == ctx.user.id)))
    return conditions


def _get(db: Session, ctx: AuthContext, quote_id: uuid.UUID) -> Quote:
    q = db.scalar(select(Quote).where(Quote.id == quote_id, *_visible(db, ctx)))
    if q is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Quote not found")
    return q


def _claim(db: Session, q: Quote, allowed: list, values: dict, refusal: str) -> None:
    """Changes the row only if it is still in the expected state; otherwise 409."""
    result = db.execute(update(Quote).where(Quote.id == q.id, Quote.organization_id == q.organization_id, *allowed).values(**values))
    if result.rowcount != 1:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, refusal)
    db.refresh(q)


def _log(db: Session, ctx: AuthContext, q: Quote, action: str) -> None:
    # Filed under the lead, so it shows in the lead's timeline and follows the lead's visibility.
    entity = ("lead", q.lead_id) if q.lead_id else ("quote", q.id)
    number = f"INV-{q.invoice_seq:04d}" if action.startswith("invoice.") else f"Q-{q.seq:04d}"
    log_activity(db, ctx, entity_type=entity[0], entity_id=entity[1], action=action, details={"number": number, "total": float(q.total)})


def _fill(q: Quote, body: QuoteWrite) -> None:
    try:
        q.subtotal, q.tax, q.total = totals([(i.quantity, i.unit_price) for i in body.items], body.tax_percent)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    q.title = body.title
    q.items = [{"description": i.description, "quantity": str(i.quantity), "unit_price": str(i.unit_price)} for i in body.items]
    q.tax_percent = body.tax_percent
    q.valid_until = body.valid_until
    q.seller_details = body.seller_details
    q.notes = body.notes


def _next(db: Session, ctx: AuthContext, column) -> int:
    return (db.scalar(select(func.max(column)).where(Quote.organization_id == ctx.organization_id)) or 0) + 1


@router.get("", response_model=QuoteList)
def list_quotes(
    lead_id: uuid.UUID | None = None,
    show: Show | None = None,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> QuoteList:
    conditions = _visible(db, ctx)
    if lead_id is not None:
        get_visible_lead(db, ctx, lead_id)
        conditions.append(Quote.lead_id == lead_id)
    unpaid = [Quote.invoice_seq.is_not(None), Quote.paid_at.is_(None)]
    owed = db.scalar(select(func.sum(Quote.total)).where(*conditions, *unpaid)) or 0
    if show == "unpaid":
        conditions += unpaid
    elif show == "paid":
        conditions.append(Quote.paid_at.is_not(None))
    elif show:
        conditions.append(Quote.status == show)
    rows = db.scalars(select(Quote).where(*conditions).order_by(Quote.seq.desc()).limit(LIST_LIMIT)).all()
    return QuoteList(items=[_out(q) for q in rows], unpaid_total=float(owed))


@router.get("/defaults", response_model=QuoteDefaults)
def defaults(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QuoteDefaults:
    """Your business details and tax rate from the latest quote, so they are typed once."""
    last = db.scalar(select(Quote).where(Quote.organization_id == ctx.organization_id).order_by(Quote.seq.desc()).limit(1))
    return QuoteDefaults(seller_details=last.seller_details if last else "", tax_percent=float(last.tax_percent) if last else 0)


@router.post("", response_model=QuoteOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(rate_limit("quote", 30))])
def create_quote(body: QuoteCreate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QuoteOut:
    lead = get_visible_lead(db, ctx, body.lead_id)
    q = Quote(
        organization_id=ctx.organization_id,
        lead_id=lead.id,
        created_by=ctx.user.id,
        seq=_next(db, ctx, Quote.seq),
        status="draft",
        customer_name=lead.name,
        customer_company=lead.company,
        customer_email=lead.email,
    )
    _fill(q, body)
    db.add(q)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Someone else saved a quote at the same moment. Please try again.") from None
    _log(db, ctx, q, "quote.created")
    db.commit()
    db.refresh(q)
    return _out(q)


@router.get("/{quote_id}", response_model=QuoteOut)
def get_quote(quote_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QuoteOut:
    return _out(_get(db, ctx, quote_id))


def _done(db: Session, q: Quote) -> QuoteOut:
    db.commit()
    db.refresh(q)
    return _out(q)


@router.put("/{quote_id}", response_model=QuoteOut)
def update_quote(
    quote_id: uuid.UUID, body: QuoteWrite, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    if q.status != "draft":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a draft can be edited. Reopen the quote first.")
    _fill(q, body)
    return _done(db, q)


@router.delete("/{quote_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quote(quote_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    q = _get(db, ctx, quote_id)
    # Invoice numbers must have no gaps, and anything a customer has seen stays on record.
    if q.status != "draft" or q.invoice_seq:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a draft can be deleted.")
    _log(db, ctx, q, "quote.deleted")
    db.delete(q)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{quote_id}/send", response_model=QuoteOut)
def mark_sent(quote_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    _claim(db, q, [Quote.status == "draft"], {"status": "sent"}, "Only a draft can be marked as sent.")
    _log(db, ctx, q, "quote.sent")
    return _done(db, q)


@router.post("/{quote_id}/reopen", response_model=QuoteOut)
def reopen(quote_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    _claim(db, q, [Quote.status.in_(["sent", "declined"])], {"status": "draft"}, "Only a sent or declined quote can be reopened.")
    _log(db, ctx, q, "quote.reopened")
    return _done(db, q)


@router.post("/{quote_id}/decline", response_model=QuoteOut)
def decline(quote_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    _claim(db, q, [Quote.status.in_(["draft", "sent"])], {"status": "declined"}, "This quote has already been decided.")
    _log(db, ctx, q, "quote.declined")
    return _done(db, q)


@router.post("/{quote_id}/accept", response_model=QuoteOut)
def accept(
    quote_id: uuid.UUID, body: AcceptRequest, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    _claim(
        db, q, [Quote.status.in_(["draft", "sent"])], {"status": "accepted", "accepted_at": _now()},
        "This quote has already been decided.",
    )
    if body.record_sale:
        lead = visible_lead(db, ctx, q.lead_id) if q.lead_id else None
        owner = lead.assigned_to if lead else None
        # The lead's owner gets the credit, unless they have since left the company.
        if owner and not db.scalar(
            select(OrganizationMember.id).where(
                OrganizationMember.profile_id == owner, OrganizationMember.organization_id == ctx.organization_id
            )
        ):
            owner = None
        # Revenue is the amount before tax: tax is collected for the government, not earned.
        sale = add_sale(
            db, ctx, lead=lead, salesperson_id=owner or ctx.user.id, amount=q.subtotal, sold_at=_now(), mark_won=True
        )
        q.sale_id = sale.id
    _log(db, ctx, q, "quote.accepted")
    return _done(db, q)


@router.post("/{quote_id}/invoice", response_model=QuoteOut)
def make_invoice(
    quote_id: uuid.UUID, body: InvoiceRequest, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    if body.due_date and body.due_date < date.today():
        raise HTTPException(422, "The due date cannot be in the past.")
    try:
        _claim(
            db, q, [Quote.status == "accepted", Quote.invoice_seq.is_(None)],
            {"invoice_seq": _next(db, ctx, Quote.invoice_seq), "invoiced_at": _now(), "due_date": body.due_date},
            "Only an accepted quote without an invoice can be invoiced.",
        )
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Another invoice was created at the same moment. Please try again.") from None
    _log(db, ctx, q, "invoice.created")
    return _done(db, q)


@router.post("/{quote_id}/paid", response_model=QuoteOut)
def mark_paid(quote_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    _claim(
        db, q, [Quote.invoice_seq.is_not(None), Quote.paid_at.is_(None)], {"paid_at": _now()},
        "Only an unpaid invoice can be marked as paid.",
    )
    _log(db, ctx, q, "invoice.paid")
    return _done(db, q)


@router.delete("/{quote_id}/paid", response_model=QuoteOut)
def undo_paid(
    quote_id: uuid.UUID, ctx: AuthContext = Depends(require_permission("goals.manage")), db: Session = Depends(get_db)
) -> QuoteOut:
    q = _get(db, ctx, quote_id)
    _claim(db, q, [Quote.paid_at.is_not(None)], {"paid_at": None}, "This invoice is not marked as paid.")
    _log(db, ctx, q, "invoice.unpaid")
    return _done(db, q)
