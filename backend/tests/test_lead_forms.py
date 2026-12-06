import time

from app.core.config import get_settings
from app.core.ratelimit import limiter
from app.db.models import ActivityLog, Lead, LeadForm, LeadNote, Notification
from app.services import public_forms as pf
from tests.conftest import login, signup

URL = "/api/v1/lead-forms"
BODY = {"name": "Website contact", "title": "Talk to us"}


def hire(client, owner, email, role="employee"):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": email.split("@")[0].title(), "password": "supersecret1", "role": role})
    assert r.status_code == 201, r.text
    return r.json()["id"], login(client, email, "supersecret1")


def make(client, h, **kw):
    r = client.post(URL, headers=h, json={**BODY, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def old_token(slug, age=10):
    return pf.make_token(slug, now=time.time() - age)


def sub(client, slug, **kw):
    return client.post(f"/api/v1/public/forms/{slug}/submit", json={"name": "Asha Rao", "email": "asha@x.com", "token": old_token(slug), **kw})


def db_count(client, model):
    with client.session_factory() as db:
        return db.query(model).count()


# ---------------------------------------------------------------- managing
def test_only_managers_manage_forms(client):
    owner = signup(client)
    _, emp = hire(client, owner, "e@acme.com")
    assert client.get(URL, headers=emp).status_code == 403
    assert client.post(URL, headers=emp, json=BODY).status_code == 403
    assert client.get(URL).status_code == 401


def test_create_list_update_rotate_delete(client):
    h = signup(client)
    f = make(client, h)
    assert len(f["slug"]) >= 30 and f["is_active"] and f["leads_total"] == 0
    assert client.patch(f"{URL}/{f['id']}", headers=h, json={"title": "Hello", "ask_company": True}).json()["title"] == "Hello"
    assert client.patch(f"{URL}/{f['id']}", headers=h, json={"title": None}).status_code == 422
    new = client.post(f"{URL}/{f['id']}/rotate", headers=h).json()
    assert new["slug"] != f["slug"]
    assert client.get(f"/api/v1/public/forms/{f['slug']}").status_code == 404  # old link is dead
    assert client.get(f"/api/v1/public/forms/{new['slug']}").status_code == 200
    assert client.delete(f"{URL}/{f['id']}", headers=h).status_code == 204
    assert client.get(URL, headers=h).json() == []


def test_form_limit_and_assignee_must_be_in_org(client):
    h = signup(client)
    other = signup(client, email="o@b.com", org="Other")
    stranger = client.get("/api/v1/auth/me", headers=other).json()["id"]
    assert client.post(URL, headers=h, json={**BODY, "assigned_to": stranger}).status_code == 422
    for _ in range(10):
        make(client, h)
    assert client.post(URL, headers=h, json=BODY).status_code == 409


def test_other_org_cannot_touch_my_form(client):
    a, b = signup(client), signup(client, email="o@b.com", org="Other")
    f = make(client, a)
    assert client.get(URL, headers=b).json() == []
    for call in (lambda: client.patch(f"{URL}/{f['id']}", headers=b, json={"title": "x"}), lambda: client.post(f"{URL}/{f['id']}/rotate", headers=b), lambda: client.delete(f"{URL}/{f['id']}", headers=b)):
        assert call().status_code == 404


# ---------------------------------------------------------------- public view
def test_public_view_leaks_no_internal_data(client):
    h = signup(client)
    f = make(client, h)
    r = client.get(f"/api/v1/public/forms/{f['slug']}")
    assert r.status_code == 200
    assert set(r.json()) == {"title", "description", "organization_name", "ask_phone", "ask_company", "ask_city", "ask_message", "token"}
    assert r.json()["organization_name"] == "Acme"


def test_unknown_inactive_and_short_slugs_are_404(client):
    h = signup(client)
    f = make(client, h)
    client.patch(f"{URL}/{f['id']}", headers=h, json={"is_active": False})
    assert client.get(f"/api/v1/public/forms/{f['slug']}").status_code == 404
    assert sub(client, f["slug"]).status_code == 404
    assert client.get("/api/v1/public/forms/short").status_code == 404
    assert client.get("/api/v1/public/forms/" + "a" * 40).status_code == 404


# ---------------------------------------------------------------- submitting
def test_submission_creates_lead_note_notification_and_activity(client):
    h = signup(client)
    f = make(client, h, default_priority="high", ask_city=True)
    r = sub(client, f["slug"], city="Delhi", message="Interested in a demo", company="ignored")
    assert r.status_code == 200 and r.json()["ok"]
    with client.session_factory() as db:
        lead = db.query(Lead).one()
        assert (lead.name, lead.email, lead.city, lead.priority, lead.status) == ("Asha Rao", "asha@x.com", "Delhi", "high", "new")
        assert lead.source == "Web form: Website contact" and lead.form_id is not None
        assert lead.company is None  # the form doesn't ask for it, so it's dropped
        note = db.query(LeadNote).one()
        assert note.body == "Interested in a demo" and note.author_id is None
        act = db.query(ActivityLog).filter_by(action="lead.created").one()
        assert act.actor_id is None and act.details["via"] == "web form"
        assert db.query(Notification).filter_by(kind="lead_form").count() == 1
    assert client.get(URL, headers=h).json()[0]["leads_total"] == 1
    assert client.get("/api/v1/dashboard/overview", headers=h).status_code == 200  # actor-less activity renders


def test_assigned_form_assigns_and_notifies_that_person(client):
    owner = signup(client)
    uid, emp = hire(client, owner, "e@acme.com")
    f = make(client, owner, assigned_to=uid)
    sub(client, f["slug"])
    with client.session_factory() as db:
        assert str(db.query(Lead).one().assigned_to) == uid
        assert [str(n.user_id) for n in db.query(Notification).all()] == [uid]


def test_repeat_submission_adds_a_note_not_a_duplicate(client):
    h = signup(client)
    f = make(client, h)
    first, again = sub(client, f["slug"]), sub(client, f["slug"], email="ASHA@x.com", message="Any news?")
    assert first.json() == again.json()  # the visitor can't tell it was a repeat
    with client.session_factory() as db:
        assert db.query(Lead).count() == 1
        assert "Any news?" in db.query(LeadNote).one().body


def test_needs_a_way_to_contact(client):
    h = signup(client)
    f = make(client, h)
    assert sub(client, f["slug"], email=None).status_code == 422
    assert sub(client, f["slug"], email=None, phone="12ab").status_code == 422
    assert sub(client, f["slug"], email=None, phone="+91 98765 43210").status_code == 200
    g = make(client, h, ask_phone=False)
    assert sub(client, g["slug"], email=None, phone="+91 98765 43210").status_code == 422  # email required then


def test_input_is_cleaned_and_bounded(client):
    h = signup(client)
    f = make(client, h)
    assert sub(client, f["slug"], name="").status_code == 422
    assert sub(client, f["slug"], name="x" * 121).status_code == 422
    assert sub(client, f["slug"], message="m" * 1001).status_code == 422
    sub(client, f["slug"], name="A‮sha\x00  Rao", message="line\x07 one\n\n\n\nline two")
    with client.session_factory() as db:
        assert db.query(Lead).one().name == "Asha Rao"
        assert db.query(LeadNote).one().body == "line one\n\nline two"


def test_html_is_stored_as_plain_text(client):
    h = signup(client)
    f = make(client, h)
    sub(client, f["slug"], name="<script>alert(1)</script>")
    with client.session_factory() as db:
        assert db.query(Lead).one().name == "<script>alert(1)</script>"  # React escapes on display; never rendered as HTML


# ---------------------------------------------------------------- bots
def test_honeypot_gets_fake_success_and_saves_nothing(client):
    h = signup(client)
    f = make(client, h)
    r = sub(client, f["slug"], website="http://spam.example")
    assert r.status_code == 200 and r.json()["ok"]
    assert db_count(client, Lead) == 0


def test_too_fast_gets_fake_success_and_saves_nothing(client):
    h = signup(client)
    f = make(client, h)
    r = client.post(f"/api/v1/public/forms/{f['slug']}/submit", json={"name": "Bot", "email": "b@x.com", "token": pf.make_token(f["slug"])})
    assert r.status_code == 200 and db_count(client, Lead) == 0


def test_forged_expired_and_wrong_form_tokens(client):
    h = signup(client)
    f, g = make(client, h), make(client, h, name="Other")
    post = lambda slug, token: client.post(f"/api/v1/public/forms/{slug}/submit", json={"name": "A", "email": "a@x.com", "token": token})
    assert post(f["slug"], "123.abc").status_code == 400
    assert post(f["slug"], "garbage").status_code == 400
    assert post(f["slug"], pf.make_token(g["slug"], now=time.time() - 10)).status_code == 400  # token from another form
    assert post(f["slug"], pf.make_token(f["slug"], now=time.time() - pf.MAX_AGE_SECONDS - 60)).status_code == 400
    assert db_count(client, Lead) == 0


def test_token_check_unit():
    now = 1_000_000.0
    assert pf.check_token("s", pf.make_token("s", now - 10), now) == "ok"
    assert pf.check_token("s", pf.make_token("s", now - 1), now) == "too_fast"
    assert pf.check_token("s", pf.make_token("s", now - 99999), now) == "expired"
    t = pf.make_token("s", now - 10)
    assert pf.check_token("s", t[:-1] + ("0" if t[-1] != "0" else "1"), now) == "invalid"


def test_rate_limit_per_ip_and_form(client):
    get_settings().rate_limit_enabled = True
    limiter.reset()
    h = signup(client)
    f = make(client, h)
    codes = [sub(client, f["slug"], email=f"a{i}@x.com").status_code for i in range(7)]
    assert codes[:5] == [200] * 5 and codes[5:] == [429, 429]


def test_daily_cap(client, monkeypatch):
    monkeypatch.setattr("app.api.v1.public_forms.DAILY_CAP_PER_FORM", 2)
    h = signup(client)
    f = make(client, h)
    codes = [sub(client, f["slug"], email=f"a{i}@x.com").status_code for i in range(3)]
    assert codes == [200, 200, 429]


def test_org_lead_cap(client):
    h = signup(client)
    f = make(client, h)
    get_settings().max_leads_per_org = 0
    try:
        assert sub(client, f["slug"]).status_code == 503
    finally:
        get_settings().max_leads_per_org = 20000


def test_deleting_form_keeps_its_leads(client):
    h = signup(client)
    f = make(client, h)
    sub(client, f["slug"])
    assert client.delete(f"{URL}/{f['id']}", headers=h).status_code == 204
    with client.session_factory() as db:
        lead = db.query(Lead).one()
        assert lead.form_id is None and db.query(LeadForm).count() == 0


def test_no_workflow_runs_for_public_leads(client):
    h = signup(client)
    client.post("/api/v1/workflows", headers=h, json={"name": "wf", "trigger_type": "lead_created", "steps": [{"type": "draft_email", "tone": "friendly", "purpose": "follow_up"}]})
    f = make(client, h)
    sub(client, f["slug"])
    assert client.get("/api/v1/workflows/executions", headers=h).status_code in (200, 404)
    with client.session_factory() as db:
        from app.db.models import WorkflowExecution
        assert db.query(WorkflowExecution).count() == 0


def test_cors_preflight_for_public_endpoints(client):
    r = client.options("/api/v1/public/forms/x" * 3 + "/submit", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"})
    assert r.status_code == 200