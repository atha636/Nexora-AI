import uuid
from datetime import datetime, timedelta, timezone

from app.db.models import Lead, Organization, Sale
from app.services.forecast import fit_line
from app.services.scoring import score_lead
from tests.conftest import signup

NOW = datetime(2026, 11, 15, 12, tzinfo=timezone.utc)


def mk(**kw) -> Lead:
    base = dict(id=uuid.uuid4(), organization_id=uuid.uuid4(), name="L", status="new", priority="medium", created_at=NOW - timedelta(days=1), last_contacted_at=None)
    return Lead(**{**base, **kw})


def points(s):
    return {r.label: r.points for r in s.reasons}


# ---------------------------------------------------------------- scoring (pure)
def test_a_bare_new_lead_is_cold():
    s = score_lead(mk(), now=NOW)
    assert s.score == 20 + 12 + 5 and s.band == "cold"  # base + medium priority + new


def test_a_great_lead_is_hot_and_explains_itself():
    lead = mk(status="qualified", priority="high", email="a@b.com", phone="1", company="Acme", last_contacted_at=NOW - timedelta(days=1))
    s = score_lead(lead, open_tasks=1, recent_notes=2, now=NOW)
    assert s.score == 100 and s.band == "hot"  # clamped at 100
    assert points(s)["High priority"] == 25 and points(s)["A follow-up is planned"] == 5
    assert sum(r.points for r in s.reasons) >= s.score


def test_going_cold_and_never_contacted_cost_points():
    stale = score_lead(mk(last_contacted_at=NOW - timedelta(days=30)), now=NOW)
    assert points(stale)["Not contacted for 30 days"] == -10
    ignored = score_lead(mk(created_at=NOW - timedelta(days=10)), now=NOW)
    assert points(ignored)["Never contacted"] == -10
    fresh = score_lead(mk(created_at=NOW - timedelta(hours=5)), now=NOW)
    assert "Never contacted" not in points(fresh)  # a lead from today has not been ignored yet


def test_recency_tiers_and_floor():
    assert points(score_lead(mk(last_contacted_at=NOW - timedelta(days=2)), now=NOW))["Contacted in the last 3 days"] == 15
    assert points(score_lead(mk(last_contacted_at=NOW - timedelta(days=6)), now=NOW))["Contacted in the last week"] == 10
    worst = score_lead(mk(priority="low", created_at=NOW - timedelta(days=40)), now=NOW)
    assert worst.score >= 0 and worst.band == "cold"


def test_closed_leads_are_not_scored():
    for st in ("won", "lost"):
        s = score_lead(mk(status=st, priority="high"), now=NOW)
        assert (s.score, s.band) == (0, "closed")


def test_bands():
    assert score_lead(mk(status="qualified", priority="high", email="a@b.com", last_contacted_at=NOW), now=NOW).band == "hot"
    assert score_lead(mk(priority="high", email="a@b.com", phone="1"), now=NOW).band == "warm"


# ---------------------------------------------------------------- forecast maths (pure)
def test_fit_line_recovers_a_trend():
    a, b, sd = fit_line([100, 200, 300, 400])
    assert round(a) == 100 and round(b) == 100 and sd < 1e-6
    assert fit_line([50, 50, 50])[1] == 0
    assert fit_line([7])[1] == 0  # one point has no slope


# ---------------------------------------------------------------- API
def org_id(client):
    with client.session_factory() as db:
        return db.query(Organization).first().id


def add_sales(client, per_month: list[float], *, deals=2):
    """Revenue for the last full months, oldest first, ending last month."""
    oid = org_id(client)
    now = datetime.now(timezone.utc)
    y, m = now.year, now.month
    months = []
    for _ in per_month:
        m -= 1
        if m == 0:
            m, y = 12, y - 1
        months.append((y, m))
    with client.session_factory() as db:
        for (yy, mm), total in zip(reversed(months), per_month):
            for _ in range(deals):
                db.add(Sale(organization_id=oid, amount=total / deals, sold_at=datetime(yy, mm, 10, tzinfo=timezone.utc)))
        db.commit()


def test_forecast_needs_enough_history(client):
    h = signup(client)
    r = client.get("/api/v1/analytics/forecast", headers=h).json()
    assert r["enough_data"] is False and r["next_month"] is None and "at least 3" in r["note"]
    add_sales(client, [1000, 1200])
    r = client.get("/api/v1/analytics/forecast", headers=h).json()
    assert r["enough_data"] is False and "Only 2 full months" in r["note"]
    assert all(p["forecast"] is None for p in r["points"])


def test_forecast_follows_a_steady_trend_and_marks_the_current_month(client):
    h = signup(client)
    add_sales(client, [1000, 2000, 3000, 4000, 5000, 6000])
    r = client.get("/api/v1/analytics/forecast?horizon=3", headers=h).json()
    assert r["enough_data"] is True
    fc = [p for p in r["points"] if p["forecast"] is not None]
    assert len(fc) == 3 and [round(p["forecast"]) for p in fc] == [7000, 8000, 9000]  # a perfect line
    assert r["next_month"] == fc[0]["forecast"]
    assert all(p["low"] <= p["forecast"] <= p["high"] for p in fc)
    current = [p for p in r["points"] if p["partial"]]
    assert len(current) == 1 and current[0]["forecast"] is not None  # in-progress month is shown but never fitted
    assert r["trend_pct"] == round(1000 / 3500 * 100, 1) and r["confidence"] in ("medium", "high")
    assert r["pipeline"]["avg_deal"] == 1750.0  # 21000 / 12 deals... six months of 2 deals each


def test_noisy_history_gives_low_confidence_and_non_negative_range(client):
    h = signup(client)
    add_sales(client, [100, 5000, 50, 4000, 10, 3000])
    r = client.get("/api/v1/analytics/forecast", headers=h).json()
    assert r["confidence"] == "low"
    assert all(p["low"] >= 0 and p["forecast"] >= 0 for p in r["points"] if p["forecast"] is not None)


def test_pipeline_uses_a_default_rate_until_there_is_enough_history(client):
    h = signup(client)
    add_sales(client, [1000, 1000, 1000])
    for i in range(3):
        client.post("/api/v1/leads", headers=h, json={"name": f"Open {i}", "priority": "high"})
    p = client.get("/api/v1/analytics/forecast", headers=h).json()["pipeline"]
    assert p["open_leads"] == 3 and p["win_rate_pct"] == 20.0 and "default" in p["win_rate_basis"]
    assert 0 < p["expected_deals"] < 3 and p["expected_revenue"] == round(p["expected_deals"] * p["avg_deal"], 2)


def test_forecast_is_per_organization(client):
    a = signup(client, "a@a.com", "A")
    add_sales(client, [100, 200, 300, 400])
    b = signup(client, "b@b.com", "B")
    assert client.get("/api/v1/analytics/forecast", headers=a).json()["enough_data"] is True
    assert client.get("/api/v1/analytics/forecast", headers=b).json()["enough_data"] is False
    assert client.get("/api/v1/analytics/forecast?horizon=9", headers=a).status_code == 422
    assert client.get("/api/v1/analytics/forecast").status_code in (401, 403)


def test_score_endpoints_and_isolation(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    hot = client.post("/api/v1/leads", headers=a, json={"name": "Hot", "priority": "high", "email": "h@x.com", "phone": "1", "company": "C", "status": "qualified"}).json()["id"]
    cold = client.post("/api/v1/leads", headers=a, json={"name": "Cold", "priority": "low"}).json()["id"]
    won = client.post("/api/v1/leads", headers=a, json={"name": "Won", "status": "won"}).json()["id"]
    one = client.get(f"/api/v1/scoring/leads/{hot}", headers=a).json()
    assert one["band"] in ("hot", "warm") and one["reasons"][0]["label"] == "Starting score"
    top = client.get("/api/v1/scoring/hot-leads?limit=5", headers=a).json()
    assert [x["name"] for x in top] == ["Hot", "Cold"]  # closed leads are not listed
    assert top[0]["score"] > top[1]["score"]
    ids = [hot, cold, won, str(uuid.uuid4())]
    look = client.post("/api/v1/scoring/lookup", headers=a, json={"ids": ids}).json()
    assert set(look) == {hot, cold, won} and look[won]["band"] == "closed"
    # another organization sees none of it
    assert client.get(f"/api/v1/scoring/leads/{hot}", headers=b).status_code == 404
    assert client.post("/api/v1/scoring/lookup", headers=b, json={"ids": ids}).json() == {}
    assert client.get("/api/v1/scoring/hot-leads", headers=b).json() == []
    assert client.post("/api/v1/scoring/lookup", headers=a, json={"ids": [hot] * 101}).status_code == 422
    assert client.get("/api/v1/scoring/hot-leads?limit=99", headers=a).status_code == 422


def test_scores_react_to_notes_and_tasks(client):
    h = signup(client)
    lid = client.post("/api/v1/leads", headers=h, json={"name": "X"}).json()["id"]
    before = client.get(f"/api/v1/scoring/leads/{lid}", headers=h).json()["score"]
    client.post(f"/api/v1/leads/{lid}/notes", headers=h, json={"body": "spoke"})
    client.post("/api/v1/tasks", headers=h, json={"title": "call", "lead_id": lid})
    after = client.get(f"/api/v1/scoring/leads/{lid}", headers=h).json()
    assert after["score"] == before + 10


def test_pipeline_uses_overall_conversion_once_there_are_enough_leads(client):
    h = signup(client)
    add_sales(client, [1000, 1000, 1000])
    for i in range(10):
        client.post("/api/v1/leads", headers=h, json={"name": f"L{i}", "status": "won" if i < 2 else "new"})
    p = client.get("/api/v1/analytics/forecast", headers=h).json()["pipeline"]
    assert p["win_rate_pct"] == 20.0 and "overall conversion across 10 leads" in p["win_rate_basis"]
    assert p["open_leads"] == 8 and p["expected_deals"] < 8