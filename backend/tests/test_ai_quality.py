import uuid
from datetime import timedelta

from sqlalchemy import select

from app.db.models import AgentRun, AnswerFeedback, Conversation, Message, ToolExecution, utcnow
from tests.conftest import login, signup

OVERVIEW = "/api/v1/ai-quality/overview"


def hire(client, owner, email, role="employee"):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": email.split("@")[0].title(), "password": "supersecret1", "role": role})
    assert r.status_code == 201, r.text
    return login(client, email, "supersecret1")


def me(client, h):
    j = client.get("/api/v1/auth/me", headers=h).json()
    return uuid.UUID(j["id"]), uuid.UUID(j["organization"]["id"])


def seed_answer(client, h, *, status="completed", ms=1000, error=None, tools=(), when=None):
    """A conversation for this user with one question, one answer and the run behind it. Returns (message_id, conversation_id, trace)."""
    uid, org = me(client, h)
    when = when or utcnow()
    trace = uuid.uuid4().hex
    with client.session_factory() as db:
        convo = Conversation(organization_id=org, user_id=uid, title="t")
        db.add(convo)
        db.flush()
        run = AgentRun(organization_id=org, user_id=uid, conversation_id=convo.id, trace_id=trace, status=status, model="m", steps=1, tool_call_count=len(tools), prompt_tokens=100, completion_tokens=50, error_message=error, started_at=when, duration_ms=ms)
        db.add(run)
        db.flush()
        for i, (name, st) in enumerate(tools):
            db.add(ToolExecution(run_id=run.id, organization_id=org, sequence=i, tool_name=name, status=st, duration_ms=40))
        db.add(Message(conversation_id=convo.id, organization_id=org, role="user", content="private question", created_at=when))
        msg = Message(conversation_id=convo.id, organization_id=org, role="assistant", content="private answer", run_id=run.id, created_at=when)
        db.add(msg)
        db.commit()
        return msg.id, convo.id, trace


def fb(client, h, mid, rating="up", reason=None):
    return client.put(f"/api/v1/agent/messages/{mid}/feedback", headers=h, json={"rating": rating, "reason": reason})


# ---------------------------------------------------------------- giving feedback
def test_rate_change_and_clear(client):
    h = signup(client)
    mid, cid, _ = seed_answer(client, h)
    assert fb(client, h, mid, "up").json() == {"message_id": str(mid), "rating": "up", "reason": None}
    r = fb(client, h, mid, "down", "  Wrong   city  ")
    assert r.json()["rating"] == "down" and r.json()["reason"] == "Wrong city"  # replaced, whitespace tidied
    assert len(client.get(f"/api/v1/agent/conversations/{cid}/feedback", headers=h).json()) == 1
    assert client.delete(f"/api/v1/agent/messages/{mid}/feedback", headers=h).status_code == 204
    assert client.get(f"/api/v1/agent/conversations/{cid}/feedback", headers=h).json() == []


def test_reason_only_kept_for_thumbs_down(client):
    h = signup(client)
    mid, _, _ = seed_answer(client, h)
    assert fb(client, h, mid, "up", "great").json()["reason"] is None


def test_validation(client):
    h = signup(client)
    mid, _, _ = seed_answer(client, h)
    assert fb(client, h, mid, "meh").status_code == 422
    assert fb(client, h, mid, "down", "x" * 301).status_code == 422
    assert fb(client, h, uuid.uuid4()).status_code == 404


def test_only_assistant_answers_can_be_rated(client):
    h = signup(client)
    _, cid, _ = seed_answer(client, h)
    with client.session_factory() as db:
        user_msg = db.scalar(select(Message).where(Message.conversation_id == cid, Message.role == "user"))
        uid = user_msg.id
    assert fb(client, h, uid).status_code == 404


def test_cannot_rate_someone_elses_conversation_or_another_orgs(client):
    owner = signup(client)
    mid, cid, _ = seed_answer(client, owner)
    emp = hire(client, owner, "emp@acme.com")
    assert fb(client, emp, mid).status_code == 404  # same org, but a private conversation
    assert client.get(f"/api/v1/agent/conversations/{cid}/feedback", headers=emp).status_code == 404
    assert client.delete(f"/api/v1/agent/messages/{mid}/feedback", headers=emp).status_code == 404
    other = signup(client, email="x@other.com", org="Other")
    assert fb(client, other, mid).status_code == 404
    assert client.get(f"/api/v1/agent/conversations/{cid}/feedback", headers=other).status_code == 404


def test_feedback_survives_clearing_the_conversation(client):
    h = signup(client)
    mid, cid, _ = seed_answer(client, h)
    fb(client, h, mid, "down", "bad")
    assert client.delete(f"/api/v1/agent/conversations/{cid}", headers=h).status_code == 204
    with client.session_factory() as db:
        row = db.scalar(select(AnswerFeedback))
        assert row is not None and row.message_id is None and row.rating == "down"
    assert client.get(OVERVIEW, headers=h).json()["down"] == 1


# ---------------------------------------------------------------- the dashboard numbers
def test_overview_is_empty_without_data(client):
    h = signup(client)
    o = client.get(OVERVIEW, headers=h).json()
    assert o["runs"] == 0 and o["success_rate"] is None and o["satisfaction"] is None and o["p95_ms"] is None
    assert o["daily"] == [] and o["tools"] == [] and o["failure_reasons"] == [] and o["needs_attention"] == []


def test_overview_numbers(client):
    h = signup(client)
    a, _, _ = seed_answer(client, h, ms=1000, tools=[("search_leads", "ok"), ("get_sales_summary", "ok")])
    b, _, trace_b = seed_answer(client, h, ms=3000, tools=[("search_leads", "error")])
    seed_answer(client, h, status="failed", ms=500, error="The model took too long.")
    seed_answer(client, h, status="failed", ms=500, error="The model took too long.")
    seed_answer(client, h, status="running", ms=None)
    fb(client, h, a, "up")
    fb(client, h, b, "down", "Missed two leads")
    o = client.get(OVERVIEW, headers=h).json()
    assert o["runs"] == 5
    assert o["success_rate"] == 0.5  # 2 of 4 finished runs; the running one is not counted
    assert o["p50_ms"] == 1000 and o["p95_ms"] == 3000
    assert o["avg_tool_calls"] == 0.6 and o["avg_tokens"] == 150
    assert (o["up"], o["down"], o["satisfaction"]) == (1, 1, 0.5)
    assert o["feedback_coverage"] == 0.4  # 2 of 5 answers rated
    assert o["failure_reasons"] == [{"reason": "The model took too long.", "count": 2}]
    assert o["needs_attention"][0]["reason"] == "Missed two leads" and o["needs_attention"][0]["trace_id"] == trace_b
    sl = next(t for t in o["tools"] if t["tool"] == "search_leads")
    assert sl["calls"] == 2 and sl["errors"] == 1 and sl["reliability"] == 0.5
    assert o["tools"][0]["tool"] == "search_leads"  # least reliable first
    assert len(o["daily"]) == 1 and o["daily"][0]["runs"] == 5 and o["daily"][0]["failed"] == 2 and o["daily"][0]["up"] == 1


def test_window_excludes_old_data(client):
    h = signup(client)
    seed_answer(client, h, when=utcnow() - timedelta(days=40))
    assert client.get(OVERVIEW + "?days=30", headers=h).json()["runs"] == 0
    assert client.get(OVERVIEW + "?days=60", headers=h).json()["runs"] == 1
    assert client.get(OVERVIEW + "?days=0", headers=h).status_code == 422
    assert client.get(OVERVIEW + "?days=91", headers=h).status_code == 422


def test_overview_never_exposes_conversation_text(client):
    h = signup(client)
    mid, _, _ = seed_answer(client, h)
    fb(client, h, mid, "down", "no")
    body = client.get(OVERVIEW, headers=h).text
    assert "private question" not in body and "private answer" not in body


def test_overview_needs_manager(client):
    owner = signup(client)
    emp = hire(client, owner, "emp@acme.com")
    mgr = hire(client, owner, "mgr@acme.com", "manager")
    assert client.get(OVERVIEW, headers=emp).status_code == 403
    assert client.get(OVERVIEW, headers=mgr).status_code == 200
    assert client.get(OVERVIEW).status_code == 401


def test_overview_is_per_organization(client):
    a = signup(client)
    seed_answer(client, a, status="failed", error="boom")
    b = signup(client, email="b@other.com", org="Other")
    o = client.get(OVERVIEW, headers=b).json()
    assert o["runs"] == 0 and o["failure_reasons"] == []