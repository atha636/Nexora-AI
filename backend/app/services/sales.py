"""Recording a sale. Used by "Record sale" and by accepting a quote, so both behave the same."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.api.deps import AuthContext, log_activity
from app.db.models import Lead, Sale
from app.services.goals import check_achieved


def add_sale(
    db: Session,
    ctx: AuthContext,
    *,
    lead: Lead | None,
    salesperson_id: uuid.UUID,
    amount: Decimal,
    sold_at: datetime,
    mark_won: bool,
) -> Sale:
    """Adds the sale, logs it and (optionally) marks the lead won. The caller has checked permissions and commits."""
    sale = Sale(
        organization_id=ctx.organization_id,
        lead_id=lead.id if lead else None,
        salesperson_id=salesperson_id,
        amount=amount,
        sold_at=sold_at,
    )
    db.add(sale)
    db.flush()
    log_activity(db, ctx, entity_type="sale", entity_id=sale.id, action="sale.recorded", details={"amount": float(sale.amount)})
    if mark_won and lead is not None and lead.status != "won":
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
    return sale
