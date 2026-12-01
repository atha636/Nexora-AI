"""Lead scores and the revenue forecast. Read-only and open to every member of the organization."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context
from app.db.models import Lead
from app.db.session import get_db
from app.schemas.scoring import Forecast, HotLead, LeadScore, ScoreLookup
from app.services import forecast as forecast_svc
from app.services import scoring

router = APIRouter(tags=["scoring"])


@router.get("/scoring/hot-leads", response_model=list[HotLead])
def hot_leads(limit: int = Query(8, ge=1, le=25), ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> list[HotLead]:
    return scoring.hot_leads(db, ctx.organization_id, limit)


@router.post("/scoring/lookup", response_model=dict[uuid.UUID, LeadScore])
def lookup(body: ScoreLookup, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> dict[uuid.UUID, LeadScore]:
    """Scores for the leads on one page of the list. Ids from other organizations are silently left out."""
    leads = list(db.scalars(select(Lead).where(Lead.id.in_(body.ids), Lead.organization_id == ctx.organization_id)).all())
    return {s.lead_id: s for s in scoring.score_many(db, ctx.organization_id, leads)}


@router.get("/scoring/leads/{lead_id}", response_model=LeadScore)
def lead_score(lead_id: uuid.UUID, ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> LeadScore:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id, Lead.organization_id == ctx.organization_id))
    if lead is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
    return scoring.score_many(db, ctx.organization_id, [lead])[0]


@router.get("/analytics/forecast", response_model=Forecast)
def revenue_forecast(
    horizon: int = Query(3, ge=1, le=6), ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> Forecast:
    return forecast_svc.build_forecast(db, ctx.organization_id, horizon)