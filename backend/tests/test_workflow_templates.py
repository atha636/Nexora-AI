"""The workflow templates gallery: browsing, and creating a real workflow from a template."""

import uuid

from app.db.models import ActivityLog, Workflow
from app.services.workflow_templates import TEMPLATES
from tests.conftest import signup
from tests.test_documents import team_member
from tests.test_workflows import llm  # noqa: F401 (reused as a pytest fixture)

WF = "/api/v1/workflows"
TMPL = f"{WF}/templates"


def test_anyone_signed_in_can_browse_the_gallery(client):
    h = signup(client)
    emp = team_member(client, h, role="employee")
    for headers in (h, emp):
        r = client.get(TMPL, headers=headers)
        assert r.status_code == 200
        items = r.json()
        assert {t["id"] for t in items} == {t["id"] for t in TEMPLATES}
        # every template that drafts an email also ends with approval: nothing is ever sent by itself
        for t in items:
            kinds = [a["type"] for a in t["actions"]]
            if "draft_email" in kinds:
                assert kinds[-1] == "request_approval"


def test_gallery_needs_login(client):
    assert client.get(TMPL).status_code == 401


def test_only_admins_can_use_a_template(client):
    h = signup(client)
    mgr = team_member(client, h, role="manager")
    emp = team_member(client, h, role="employee", email="emp2@acme.com")
    for headers in (mgr, emp):
        assert client.post(f"{TMPL}/welcome-new-lead", headers=headers, json={}).status_code == 403
    assert client.post(f"{TMPL}/welcome-new-lead", headers=h, json={}).status_code == 201


def test_unknown_template_is_404(client):
    h = signup(client)
    assert client.post(f"{TMPL}/does-not-exist", headers=h, json={}).status_code == 404


def test_using_a_template_creates_a_real_active_workflow(client):
    h = signup(client)
    r = client.post(f"{TMPL}/high-priority-follow-up", headers=h, json={})
    assert r.status_code == 201
    w = r.json()
    assert w["is_active"] is True
    assert w["trigger_type"] == "lead_created"
    assert w["conditions"] == [{"field": "priority", "op": "eq", "value": "high"}]
    assert [a["type"] for a in w["actions"]] == ["draft_email", "request_approval"]
    assert any(x["id"] == w["id"] for x in client.get(WF, headers=h).json())
    with client.session_factory() as db:
        row = db.query(Workflow).filter_by(id=uuid.UUID(w["id"])).one()
        assert row.name == "High-priority lead follow-up"
        act = db.query(ActivityLog).filter_by(action="workflow.created_from_template").one()
        assert act.details == {"name": row.name, "template_id": "high-priority-follow-up"}


def test_the_name_can_be_overridden_but_nothing_else(client):
    h = signup(client)
    r = client.post(f"{TMPL}/thank-won-deal", headers=h, json={"name": "Our own thank-you flow"})
    assert r.status_code == 201
    assert r.json()["name"] == "Our own thank-you flow"
    assert r.json()["conditions"] == [{"field": "status", "op": "eq", "value": "won"}]
    assert client.post(f"{TMPL}/thank-won-deal", headers=h, json={"name": ""}).status_code == 422
    assert client.post(f"{TMPL}/thank-won-deal", headers=h, json={"name": "x" * 121}).status_code == 422
    assert client.post(f"{TMPL}/thank-won-deal", headers=h, json={"conditions": []}).status_code == 422  # extra field forbidden


def test_housekeeping_templates_need_no_approval(client):
    h = signup(client)
    w = client.post(f"{TMPL}/missing-email-flag", headers=h, json={}).json()
    assert [a["type"] for a in w["actions"]] == ["update_lead"]


def test_using_the_same_template_twice_makes_two_independent_workflows(client):
    h = signup(client)
    a = client.post(f"{TMPL}/welcome-new-lead", headers=h, json={}).json()
    b = client.post(f"{TMPL}/welcome-new-lead", headers=h, json={}).json()
    assert a["id"] != b["id"]
    client.patch(f"{WF}/{a['id']}", headers=h, json={"is_active": False})
    assert client.get(f"{WF}/{b['id']}", headers=h).json()["is_active"] is True


def test_template_is_tenant_scoped_once_created(client):
    a = signup(client)
    b = signup(client, email="o@b.com", org="Other")
    w = client.post(f"{TMPL}/welcome-new-lead", headers=a, json={}).json()
    assert client.get(f"{WF}/{w['id']}", headers=b).status_code == 404


def test_every_template_actually_runs(client, llm):  # noqa: F811
    """Not just schema-valid: each manual template drives a real workflow run through the engine."""
    from tests.test_analytics import make_lead

    h = signup(client)
    lead = make_lead(client, h, name="Priya", email="priya@x.com", priority="high", status="won", city="Delhi")
    for t in TEMPLATES:
        w = client.post(f"{TMPL}/{t['id']}", headers=h, json={}).json()
        if w["trigger_type"] != "manual":
            continue  # lead_created templates are exercised by the lead-creation trigger tests already
        r = client.post(f"{WF}/{w['id']}/execute", headers=h, json={"lead_id": lead["id"]})
        assert r.status_code == 201, (t["id"], r.text)
        # "skipped" = the template's own conditions didn't match this particular lead (one lead can't be
        # high-priority, won AND qualified at once); what matters is the engine ran the definition cleanly.
        assert r.json()["status"] in ("completed", "waiting_approval", "skipped"), (t["id"], r.json())