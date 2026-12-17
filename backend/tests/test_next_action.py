from datetime import timedelta
from types import SimpleNamespace

from app.db.models import utcnow
from app.services.scoring import next_action, score_lead

NOW = utcnow()


def lead(**kw):
    base = dict(id="00000000-0000-0000-0000-000000000001", status="new", priority="medium", email="a@b.com", phone=None, company=None,
                last_contacted_at=None, created_at=NOW - timedelta(days=1))
    return SimpleNamespace(**(base | kw))


def act(open_tasks=0, **kw):
    return next_action(lead(**kw), open_tasks=open_tasks, now=NOW)


def test_no_contact_details_comes_first():
    a = act(email=None, phone=None, priority="high")
    assert (a.kind, a.urgency) == ("reach", "high")


def test_never_contacted_prefers_email_then_call_and_gets_urgent_when_old_or_high():
    assert act().kind == "email" and act().urgency == "normal"
    assert act(email=None, phone="123").kind == "call"
    assert act(created_at=NOW - timedelta(days=5)).urgency == "high"
    assert act(priority="high").urgency == "high"


def test_stale_lead_is_re_engaged():
    a = act(last_contacted_at=NOW - timedelta(days=20), status="contacted")
    assert a.title == "Re-engage" and "20 days" in a.detail


def test_qualified_lead_needs_a_closing_step():
    recent = NOW - timedelta(days=5)
    assert act(status="qualified", last_contacted_at=recent).kind == "task"
    assert act(status="qualified", last_contacted_at=recent, open_tasks=1).kind == "decide"


def test_recent_contact_waits_or_plans_a_follow_up():
    recent = NOW - timedelta(days=1)
    assert act(status="contacted", last_contacted_at=recent, open_tasks=1).kind == "none"
    a = act(status="contacted", last_contacted_at=recent)
    assert a.kind == "task" and a.urgency == "low"


def test_middle_ground_asks_for_a_follow_up():
    a = act(status="contacted", last_contacted_at=NOW - timedelta(days=9), priority="high")
    assert (a.title, a.urgency) == ("Follow up", "high")


def test_score_carries_the_action_and_closed_leads_have_none():
    assert score_lead(lead(), now=NOW).next_action.kind == "email"
    assert score_lead(lead(status="won"), now=NOW).next_action is None


def test_endpoint_returns_the_action(client):
    from tests.conftest import signup
    from tests.test_analytics import make_lead

    h = signup(client)
    made = make_lead(client, h, name="Asha", email="asha@example.com")
    body = client.get(f"/api/v1/scoring/leads/{made['id']}", headers=h).json()
    assert body["next_action"]["kind"] == "email" and body["next_action"]["title"] == "Make first contact"