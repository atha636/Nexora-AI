"""Revenue forecast. A straight-line trend fitted to the last full months, with an honest range.
It is a planning aid, not a promise: with little or noisy history it says so (confidence "low")."""

import math
import uuid
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Lead, Sale
from app.schemas.scoring import Forecast, ForecastPoint, Pipeline
from app.services import analytics
from app.services.scoring import score_many

MIN_MONTHS = 3  # full months with data before we are willing to forecast
Z80 = 1.28  # about an 80% range


def fit_line(ys: list[float]) -> tuple[float, float, float]:
    """Least squares y = a + b*x for x = 0..n-1. Returns (a, b, residual standard deviation)."""
    n = len(ys)
    xs = list(range(n))
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx if sxx else 0.0
    a = my - b * mx
    resid = [y - (a + b * x) for x, y in zip(xs, ys)]
    sd = math.sqrt(sum(r * r for r in resid) / max(n - 2, 1)) if n > 2 else 0.0
    return a, b, sd


def _next_keys(last_key: str, count: int) -> list[str]:
    y, m = (int(p) for p in last_key.split("-"))
    out = []
    for _ in range(count):
        m += 1
        if m == 13:
            m, y = 1, y + 1
        out.append(f"{y}-{m:02d}")
    return out


def _pipeline(db: Session, org_id: uuid.UUID, avg_deal: float) -> Pipeline:
    # The overall conversion rate (won out of every lead ever added), the same figure the dashboard shows.
    # Using only closed leads would be too hopeful, because most open leads never get that far.
    total = db.scalar(select(func.count()).select_from(Lead).where(Lead.organization_id == org_id)) or 0
    won = db.scalar(select(func.count()).select_from(Lead).where(Lead.organization_id == org_id, Lead.status == "won")) or 0
    if total >= 10:
        rate, basis = won / total, f"your overall conversion across {total} leads"
    else:
        rate, basis = 0.2, "a 20% default, because there are fewer than 10 leads"
    open_leads = list(db.scalars(select(Lead).where(Lead.organization_id == org_id, Lead.status.notin_(("won", "lost"))).limit(2000)).all())
    # A better-scored lead is more likely to close: the base rate is scaled between 0.5x and 1.5x.
    expected = sum(min(rate * (0.5 + s.score / 100), 1.0) for s in score_many(db, org_id, open_leads))
    return Pipeline(
        open_leads=len(open_leads), win_rate_pct=round(rate * 100, 1), win_rate_basis=basis,
        avg_deal=round(avg_deal, 2), expected_deals=round(expected, 1), expected_revenue=round(expected * avg_deal, 2),
    )


def build_forecast(db: Session, org_id: uuid.UUID, horizon: int = 3, now: datetime | None = None) -> Forecast:
    now = now or datetime.now(timezone.utc)
    history = analytics.monthly_revenue(db, org_id, 12)
    current = analytics.month_keys(1, now)[0]
    full = [m for m in history if m.month != current]  # the month in progress is incomplete, so it is not fitted
    first = next((i for i, m in enumerate(full) if m.revenue > 0), None)  # ignore the empty months before the first sale
    used = full[first:] if first is not None else []

    deals = sum(m.deals for m in used)
    avg_deal = sum(m.revenue for m in used) / deals if deals else 0.0
    pipeline = _pipeline(db, org_id, avg_deal)

    points = [ForecastPoint(month=m.month, revenue=m.revenue, forecast=None, low=None, high=None, partial=m.month == current) for m in history]
    if len(used) < MIN_MONTHS:
        return Forecast(
            points=points, enough_data=False, confidence="low", trend_pct=None, next_month=None,
            method="Needs at least 3 full months of sales.", pipeline=pipeline,
            note=f"Only {len(used)} full month{'s' if len(used) != 1 else ''} of sales so far. A forecast needs at least {MIN_MONTHS}.",
        )

    ys = [m.revenue for m in used]
    a, b, sd = fit_line(ys)
    mean = sum(ys) / len(ys)
    n = len(ys)
    # the month in progress is the first forecast month
    for i, key in enumerate(_next_keys(used[-1].month, horizon), start=0):
        est = max(a + b * (n + i), 0.0)
        width = Z80 * sd * math.sqrt(1 + 1 / n + (n + i - (n - 1) / 2) ** 2 / max(sum((x - (n - 1) / 2) ** 2 for x in range(n)), 1))
        existing = next((p for p in points if p.month == key), None)
        target = existing or ForecastPoint(month=key, revenue=None, forecast=None, low=None, high=None)
        target.forecast, target.low, target.high = round(est, 2), round(max(est - width, 0.0), 2), round(est + width, 2)
        if existing is None:
            points.append(target)
    noise = sd / mean if mean else 1.0
    confidence = "high" if n >= 9 and noise < 0.25 else "medium" if n >= 6 and noise < 0.5 else "low"
    # How fast the fitted line rises or falls, as a share of the average month. (An average of month-to-month
    # changes would be thrown off by one very small month, e.g. +265%.)
    trend = round(b / mean * 100, 1) if mean > 0 else None
    return Forecast(
        points=points, enough_data=True, confidence=confidence, trend_pct=trend,
        next_month=next((p.forecast for p in points if p.forecast is not None), None),
        method=f"Straight-line trend over the last {n} full months, shown with an ~80% range.",
        pipeline=pipeline,
        note="A planning aid based on past sales only. It does not know about seasons, campaigns or one-off deals.",
    )