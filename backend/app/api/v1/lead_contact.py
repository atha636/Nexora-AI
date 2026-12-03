"""Records that someone reached out to a lead (a call, a WhatsApp message or an email). The app cannot know
whether a call really happened, so this is always something a person confirms."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity
from app.core.ratelimit import rate_limit
from app.db.models import Lead
from app.db.session import get_db
from app.schemas.template import ContactLog

router = APIRouter(prefix="/leads/{lead_id}/contact", tags=["leads"])


@router.post("", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(rate_limit("contact_log", 60))])
def log_contact(lead_id: uuid.UUID, body: ContactLog, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> Response:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id, Lead.organization_id == ctx.organization_id))
    if lead is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
    lead.last_contacted_at = datetime.now(timezone.utc)
    if lead.status == "new":
        lead.status = "contacted"  # a logged contact means the lead is no longer untouched
    log_activity(db, ctx, entity_type="lead", entity_id=lead.id, action="lead.contacted", details={"name": lead.name, "channel": body.channel})
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)