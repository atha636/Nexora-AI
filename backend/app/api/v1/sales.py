import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_permission
from app.services.access import get_visible_lead, lead_conditions
from app.db.models import Lead, OrganizationMember, Sale
from app.db.session import get_db
from app.schemas.analytics import SaleCreate, SaleOut
from app.services.goals import check_achieved
from app.services.task_reminders import aware

router = APIRouter(prefix="/sales", tags=["sales"])

MAX_AMOUNT = 1_000_000_000


def _out(s: Sale) -> SaleOut:
    return SaleOut(
        id=s.id, amount=float(s.amount), sold_at=s.sold_at, lead_id=s.lead_id, salesperson_id=s.salesperson_id
    )


@router.get("", response_model=list[SaleOut])
def list_sales(
    lead_id: uuid.UUID | None = None,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[SaleOut]:
    q = select(Sale).where(Sale.organization_id == ctx.organization_id)
    if lead_id is not None:
        get_visible_lead(db, ctx, lead_id)
        q = q.where(Sale.lead_id == lead_id)
    elif limits := lead_conditions(db, ctx):
        # People with limited lead access see their own sales and those on leads they can see.
        visible = select(Lead.id).where(Lead.organization_id == ctx.organization_id, *limits)
        q = q.where(or_(Sale.salesperson_id == ctx.user.id, Sale.lead_id.in_(visible)))
    return [_out(s) for s in db.scalars(q.order_by(Sale.sold_at.desc()).limit(50)).all()]


@router.post("", response_model=SaleOut, status_code=status.HTTP_201_CREATED)
def record_sale(
    body: SaleCreate, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> SaleOut:
    # Rounded first: 0.001 is above zero but would be stored as 0.00.
    if not (0 < body.amount <= MAX_AMOUNT) or round(body.amount, 2) <= 0:
        raise HTTPException(422, f"Amount must be greater than 0 and at most {MAX_AMOUNT:,}")
    now = datetime.now(timezone.utc)
    sold_at = aware(body.sold_at) if body.sold_at else now
    if sold_at > now + timedelta(days=1):  # a day of slack for time zones
        raise HTTPException(422, "The sale date cannot be in the future")

    lead = get_visible_lead(db, ctx, body.lead_id) if body.lead_id is not None else None  # 404 if not visible
    if body.mark_won and lead is None:
        raise HTTPException(422, "Choose the lead to mark as won")

    owner = lead.assigned_to if lead else None
    salesperson_id: uuid.UUID = body.salesperson_id or owner or ctx.user.id
    # Crediting yourself or the lead's owner is normal; crediting anyone else is a manager's call.
    if salesperson_id not in (ctx.user.id, owner) and not ctx.can("goals.manage"):
        raise HTTPException(403, "Only a manager can credit this sale to someone else")
    is_member = db.scalar(
        select(OrganizationMember.id).where(
            OrganizationMember.profile_id == salesperson_id,
            OrganizationMember.organization_id == ctx.organization_id,
        )
    )
    if is_member is None:
        raise HTTPException(422, "Salesperson is not in your organization")

    sale = Sale(
        organization_id=ctx.organization_id,
        lead_id=body.lead_id,
        salesperson_id=salesperson_id,
        amount=Decimal(str(round(body.amount, 2))),
        sold_at=sold_at,
    )
    db.add(sale)
    db.flush()
    log_activity(
        db,
        ctx,
        entity_type="sale",
        entity_id=sale.id,
        action="sale.recorded",
        details={"amount": float(sale.amount)},
    )
    if body.mark_won and lead is not None and lead.status != "won":
        log_activity(
            db,
            ctx,
            entity_type="lead",
            entity_id=lead.id,
            action="lead.updated",
            details={"changed": {"status": [lead.status, "won"]}},
        )
        lead.status = "won"
    check_achieved(db, ctx.organization_id, sale)  # tells people the first time a monthly goal is reached
    db.commit()
    db.refresh(sale)
    return _out(sale)


@router.delete("/{sale_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_sale(
    sale_id: uuid.UUID,
    ctx: AuthContext = Depends(require_permission("goals.manage")),
    db: Session = Depends(get_db),
) -> None:
    """Removes a sale recorded by mistake. The lead's status is left as it is."""
    sale = db.scalar(select(Sale).where(Sale.id == sale_id, Sale.organization_id == ctx.organization_id))
    if sale is None:
        raise HTTPException(404, "Sale not found")
    if sale.lead_id is not None and lead_conditions(db, ctx):
        get_visible_lead(db, ctx, sale.lead_id)
    log_activity(
        db, ctx, entity_type="sale", entity_id=sale.id, action="sale.deleted", details={"amount": float(sale.amount)}
    )
    db.delete(sale)
    db.commit()