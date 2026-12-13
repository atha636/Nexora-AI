"""Round U: the platform console, company suspension, plan limits and read-only support sessions."""

import io
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app import cli
from app.core.security import create_support_token
from app.db.models import Organization, PlatformAuditLog, Profile, SupportSession
from app.db.tenancy import ReadOnlySession, make_read_only
from app.services import public_forms as pf
from tests.conftest import login, signup

API = "/api/v1"
P = f"{API}/platform"
REASON = "Customer reported missing leads in ticket 4821"


def make_operator(client, email="ops@nexora-ops.com", two_factor=True):
    """An operator is an ordinary account promoted from the command line. The token is taken BEFORE two-factor
    is switched on, because a login with two-factor needs a code; the console only looks at the flag."""
    h = signup(client, email, "Nexora Ops", "Ops Person")
    with client.session_factory() as db:
        u = db.scalar(select(Profile).where(Profile.email == email))
        u.is_platform_admin = True
        u.totp_enabled = two_factor
        db.commit()
    return h


def company(client, email, name):
    return signup(client, email, name, f"{name} Owner")


def org_id(client, name):
    with client.session_factory() as db:
        return db.scalar(select(Organization.id).where(Organization.name == name))


def lead(client, h, name="Lead", expect=201, **kw):
    r = client.post(f"{API}/leads", headers=h, json={"name": name, **kw})
    assert r.status_code == expect, r.text
    return r.json()


def start_view(client, ops, oid, reason=REASON, expect=201):
    r = client.post(f"{P}/companies/{oid}/view-sessions", headers=ops, json={"reason": reason})
    assert r.status_code == expect, r.text
    return r.json()


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------- who can open the console
def test_console_is_for_platform_admins_only(client):
    owner = company(client, "o@acme.com", "Acme")
    assert client.get(f"{P}/overview").status_code == 401
    assert client.get(f"{P}/overview", headers=owner).status_code == 404  # looks like it doesn't exist
    assert client.get(f"{P}/companies", headers=owner).status_code == 404
    ops = make_operator(client)
    assert client.get(f"{P}/overview", headers=ops).status_code == 200


def test_console_needs_two_factor(client):
    ops = make_operator(client, two_factor=False)
    r = client.get(f"{P}/overview", headers=ops)
    assert r.status_code == 403 and "two-factor" in r.json()["detail"]


def test_nobody_can_make_themselves_a_platform_admin_through_the_api(client):
    h = company(client, "o@acme.com", "Acme")
    client.patch(f"{API}/account/profile", headers=h, json={"full_name": "Olivia", "is_platform_admin": True})
    r = client.post(f"{API}/auth/signup", json={"email": "x@y.com", "password": "supersecret1", "full_name": "Xavier", "organization_name": "Y", "is_platform_admin": True})
    assert r.status_code in (201, 422)
    with client.session_factory() as db:
        assert not any(p.is_platform_admin for p in db.scalars(select(Profile)))
    assert client.get(f"{API}/auth/me", headers=h).json()["is_platform_admin"] is False


def test_me_tells_operators_apart(client):
    ops = make_operator(client)
    assert client.get(f"{API}/auth/me", headers=ops).json()["is_platform_admin"] is True


# ---------------------------------------------------------------- companies list and detail
def test_company_list_search_and_counts(client):
    ops = make_operator(client)
    a = company(client, "alice@acme.com", "Acme Realty")
    company(client, "bob@globex.com", "Globex")
    lead(client, a, "L1")
    lead(client, a, "L2")
    r = client.get(f"{P}/companies", headers=ops, params={"q": "acme"}).json()
    assert [c["name"] for c in r["items"]] == ["Acme Realty"]
    row = r["items"][0]
    assert (row["members"], row["leads"], row["documents"]) == (1, 2, 0)
    assert row["owner"]["email"] == "alice@acme.com" and row["status"] == "active" and row["plan"] == "free"
    assert row["last_activity"] is not None
    by_owner = client.get(f"{P}/companies", headers=ops, params={"q": "bob@globex"}).json()
    assert [c["name"] for c in by_owner["items"]] == ["Globex"]
    assert client.get(f"{P}/companies", headers=ops, params={"status": "suspended"}).json()["total"] == 0
    page = client.get(f"{P}/companies", headers=ops, params={"page_size": 2, "page": 2}).json()
    assert page["total"] == 3 and len(page["items"]) == 1  # Nexora Ops + Acme + Globex
    assert client.get(f"{P}/companies", headers=ops, params={"plan": "gold"}).status_code == 422


def test_overview_counts(client):
    ops = make_operator(client)
    a = company(client, "alice@acme.com", "Acme")
    lead(client, a, "L1")
    ov = client.get(f"{P}/overview", headers=ops).json()
    assert ov["companies"] == 2 and ov["active"] == 2 and ov["suspended"] == 0
    assert ov["leads"] == 1 and ov["by_plan"] == {"free": 2} and ov["new_last_30_days"] == 2


def test_company_detail(client):
    ops = make_operator(client)
    company(client, "alice@acme.com", "Acme")
    d = client.get(f"{P}/companies/{org_id(client, 'Acme')}", headers=ops).json()
    assert d["owners"][0]["email"] == "alice@acme.com"
    assert d["usage"]["members"] == {"used": 1, "limit": 10, "overridden": False}
    assert d["plan_label"] == "Free"
    assert client.get(f"{P}/companies/{uuid.uuid4()}", headers=ops).status_code == 404


# ---------------------------------------------------------------- plans and limits
def test_changing_a_plan_and_overriding_a_limit(client):
    ops = make_operator(client)
    company(client, "alice@acme.com", "Acme")
    oid = org_id(client, "Acme")
    d = client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"plan": "pro"}).json()
    assert d["plan"] == "pro" and d["usage"]["leads"]["limit"] == 25_000
    d = client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"lead_limit": 5}).json()
    assert d["usage"]["leads"] == {"used": 0, "limit": 5, "overridden": True}
    d = client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"lead_limit": None}).json()  # back to the plan's number
    assert d["usage"]["leads"]["limit"] == 25_000 and d["usage"]["leads"]["overridden"] is False
    d = client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"plan": "enterprise"}).json()
    assert d["usage"]["leads"]["limit"] is None
    assert client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"plan": "gold"}).status_code == 422
    assert client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"plan": None}).status_code == 422
    assert client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"lead_limit": -1}).status_code == 422
    audit = client.get(f"{P}/audit", headers=ops, params={"action": "company.plan_changed"}).json()
    assert audit["total"] == 4 and audit["items"][0]["actor_email"] == "ops@nexora-ops.com"


def test_a_company_cannot_change_its_own_plan(client):
    owner = company(client, "alice@acme.com", "Acme")
    oid = org_id(client, "Acme")
    assert client.patch(f"{P}/companies/{oid}/plan", headers=owner, json={"plan": "enterprise"}).status_code == 404
    assert client.get(f"{API}/account/plan", headers=owner).json()["plan"] == "free"


def test_lead_limit_blocks_new_leads_everywhere(client):
    ops = make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    oid = org_id(client, "Acme")
    client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"lead_limit": 2})
    lead(client, owner, "A")
    lead(client, owner, "B")
    r = client.post(f"{API}/leads", headers=owner, json={"name": "C"})
    assert r.status_code == 402 and "allows up to 2" in r.json()["detail"]
    csv = "Name\nX\nY\n"
    r = client.post(f"{API}/leads/import", headers=owner, files={"file": ("l.csv", csv.encode(), "text/csv")})
    assert r.status_code == 402, r.text
    # the public form tells the visitor nothing about plans
    form = client.post(f"{API}/lead-forms", headers=owner, json={"name": "Contact", "title": "Hi"}).json()
    slug = form["slug"]
    r = client.post(f"{API}/public/forms/{slug}/submit", json={"name": "Visitor", "email": "v@x.com", "token": pf.make_token(slug, now=time.time() - 10)})
    assert r.status_code == 503 and "plan" not in r.text.lower()
    # deleting makes room again
    leads = client.get(f"{API}/leads", headers=owner).json()["items"]
    client.delete(f"{API}/leads/{leads[0]['id']}", headers=owner)
    lead(client, owner, "C")


def test_member_limit_counts_pending_invitations(client):
    ops = make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    oid = org_id(client, "Acme")
    client.patch(f"{P}/companies/{oid}/plan", headers=ops, json={"member_limit": 2})
    add = lambda e: client.post(f"{API}/team", headers=owner, json={"email": e, "full_name": "Pat Lee", "password": "supersecret1", "role": "employee"})
    inv = client.post(f"{API}/team/invites", headers=owner, json={"email": "invited@acme.com", "role": "employee"})
    assert inv.status_code == 201
    assert add("a@acme.com").status_code == 402  # owner + a waiting invitation fill the 2 seats
    token = inv.json()["link"].rsplit("/", 1)[-1]
    ok = client.post(f"{API}/invites/{token}/accept", json={"full_name": "Ivy Invited", "password": "supersecret1"})
    assert ok.status_code == 201, ok.text  # the invitation already held its seat
    assert add("b@acme.com").status_code == 402
    assert client.get(f"{API}/account/plan", headers=owner).json()["usage"]["members"]["used"] == 2


def test_document_limit(client):
    ops = make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    client.patch(f"{P}/companies/{org_id(client, 'Acme')}/plan", headers=ops, json={"document_limit": 0})
    r = client.post(f"{API}/documents/upload", headers=owner, files={"file": ("a.txt", io.BytesIO(b"hello world"), "text/plain")})
    assert r.status_code == 402, r.text


def test_the_agent_tool_respects_the_lead_limit(client):
    from app.agent.tools import CreateLeadArgs, ToolContext, ToolError, create_lead
    from app.api.deps import context_for
    from app.db.models import OrganizationMember

    ops = make_operator(client)
    company(client, "alice@acme.com", "Acme")
    client.patch(f"{P}/companies/{org_id(client, 'Acme')}/plan", headers=ops, json={"lead_limit": 0})
    with client.session_factory() as db:
        user = db.scalar(select(Profile).where(Profile.email == "alice@acme.com"))
        auth = context_for(db, user, db.scalar(select(OrganizationMember).where(OrganizationMember.profile_id == user.id)))
        with pytest.raises(ToolError, match="allows up to 0"):
            create_lead(ToolContext(db, auth, None), CreateLeadArgs(name="Nope"))


# ---------------------------------------------------------------- suspension
def test_suspending_a_company_locks_its_people_out_and_nobody_else(client):
    ops = make_operator(client)
    acme = company(client, "alice@acme.com", "Acme")
    globex = company(client, "bob@globex.com", "Globex")
    lead(client, acme, "Secret lead")
    oid = org_id(client, "Acme")
    assert client.post(f"{P}/companies/{oid}/suspend", headers=ops, json={"reason": "short"}).status_code == 422  # a real reason is required
    d = client.post(f"{P}/companies/{oid}/suspend", headers=ops, json={"reason": "Unpaid invoice 2026-11"}).json()
    assert d["status"] == "suspended" and d["suspended_reason"] == "Unpaid invoice 2026-11"
    assert client.post(f"{P}/companies/{oid}/suspend", headers=ops, json={"reason": "Unpaid invoice again"}).status_code == 409

    assert client.get(f"{API}/leads", headers=acme).status_code == 403
    assert "suspended" in client.get(f"{API}/leads", headers=acme).json()["detail"]
    assert client.post(f"{API}/leads", headers=acme, json={"name": "New"}).status_code == 403
    me = client.get(f"{API}/auth/me", headers=acme)  # still works, so the app can explain what happened
    assert me.status_code == 200 and me.json()["organization"]["status"] == "suspended"
    assert "Unpaid" not in me.text  # the operator's note is not shown to the company
    assert client.post(f"{API}/auth/login", json={"email": "alice@acme.com", "password": "supersecret1"}).status_code == 200
    assert client.get(f"{API}/leads", headers=globex).status_code == 200  # other companies are untouched

    d = client.post(f"{P}/companies/{oid}/unsuspend", headers=ops).json()
    assert d["status"] == "active" and d["suspended_reason"] is None
    assert client.get(f"{API}/leads", headers=acme).json()["total"] == 1  # nothing was lost
    assert client.post(f"{P}/companies/{oid}/unsuspend", headers=ops).status_code == 409
    actions = [e["action"] for e in client.get(f"{P}/audit", headers=ops).json()["items"]]
    assert "company.suspended" in actions and "company.unsuspended" in actions


def test_suspended_company_public_form_and_invites_go_dark(client):
    ops = make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    form = client.post(f"{API}/lead-forms", headers=owner, json={"name": "Contact", "title": "Hi"}).json()
    slug = form["slug"]
    inv = client.post(f"{API}/team/invites", headers=owner, json={"email": "new@acme.com", "role": "employee"}).json()
    token = inv["link"].rsplit("/", 1)[-1]
    client.post(f"{P}/companies/{org_id(client, 'Acme')}/suspend", headers=ops, json={"reason": "Terms violation case 12"})
    assert client.get(f"{API}/public/forms/{slug}").status_code == 404
    r = client.post(f"{API}/public/forms/{slug}/submit", json={"name": "V", "email": "v@x.com", "token": pf.make_token(slug, now=time.time() - 10)})
    assert r.status_code == 404
    assert client.get(f"{API}/invites/{token}").status_code == 404
    assert client.post(f"{API}/invites/{token}/accept", json={"full_name": "New Person", "password": "supersecret1"}).status_code == 404


# ---------------------------------------------------------------- support sessions
def test_support_session_needs_a_reason_and_an_operator(client):
    ops = make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    oid = org_id(client, "Acme")
    start_view(client, ops, oid, reason="too short", expect=422)
    assert client.post(f"{P}/companies/{oid}/view-sessions", headers=owner, json={"reason": REASON}).status_code == 404
    assert client.post(f"{P}/companies/{uuid.uuid4()}/view-sessions", headers=ops, json={"reason": REASON}).status_code == 404


def test_support_session_is_read_only_and_sees_only_that_company(client):
    ops = make_operator(client)
    acme = company(client, "alice@acme.com", "Acme")
    globex = company(client, "bob@globex.com", "Globex")
    lead(client, acme, "Acme lead")
    lead(client, globex, "Globex lead")
    s = start_view(client, ops, org_id(client, "Acme"))
    sup = bearer(s["token"])
    assert s["organization_name"] == "Acme"

    me = client.get(f"{API}/auth/me", headers=sup).json()
    assert me["support"]["reason"] == REASON and me["support"]["operator_name"] == "Ops Person"
    assert me["organization"]["name"] == "Acme" and me["role_label"] == "Support (read-only)"
    items = client.get(f"{API}/leads", headers=sup).json()["items"]
    assert [i["name"] for i in items] == ["Acme lead"]  # Globex is invisible
    assert client.get(f"{API}/leads/{items[0]['id']}", headers=sup).status_code == 200
    glob_id = client.get(f"{API}/leads", headers=globex).json()["items"][0]["id"]
    assert client.get(f"{API}/leads/{glob_id}", headers=sup).status_code == 404

    # every kind of change is refused
    assert client.post(f"{API}/leads", headers=sup, json={"name": "Planted"}).status_code == 403
    assert client.patch(f"{API}/leads/{items[0]['id']}", headers=sup, json={"status": "won"}).status_code == 403
    assert client.delete(f"{API}/leads/{items[0]['id']}", headers=sup).status_code == 403
    assert client.post(f"{API}/team", headers=sup, json={"email": "x@acme.com", "full_name": "Eve Evil", "password": "supersecret1", "role": "admin"}).status_code == 403
    assert client.get(f"{API}/leads", headers=acme).json()["total"] == 1 and client.get(f"{API}/leads", headers=acme).json()["items"][0]["status"] != "won"
    # a support token is not a login: it cannot reach the console either
    assert client.get(f"{P}/overview", headers=sup).status_code == 401


def test_support_session_works_on_a_suspended_company(client):
    ops = make_operator(client)
    company(client, "alice@acme.com", "Acme")
    oid = org_id(client, "Acme")
    client.post(f"{P}/companies/{oid}/suspend", headers=ops, json={"reason": "Pending investigation"})
    sup = bearer(start_view(client, ops, oid)["token"])
    assert client.get(f"{API}/leads", headers=sup).status_code == 200  # support can still look, to help sort it out


def test_the_company_is_told_and_can_see_support_access(client):
    ops = make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    s = start_view(client, ops, org_id(client, "Acme"))
    notes = client.get(f"{API}/notifications", headers=owner).json()
    assert any("support opened" in n["title"] for n in notes["items"])
    access = client.get(f"{API}/account/support-access", headers=owner).json()
    assert len(access) == 1 and access[0]["reason"] == REASON and access[0]["admin_name"] == "Ops Person" and access[0]["ended_at"] is None
    log = client.get(f"{API}/activity", headers=owner, params={"limit": 50}).json()["items"]
    assert any(i["action"] == "support.view_started" for i in log)
    client.post(f"{P}/view-sessions/{s['session_id']}/end", headers=ops)
    assert client.get(f"{API}/account/support-access", headers=owner).json()[0]["ended_at"] is not None


def test_support_access_list_is_only_for_people_who_manage_settings(client):
    make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    emp = client.post(f"{API}/team", headers=owner, json={"email": "e@acme.com", "full_name": "Eli Emp", "password": "supersecret1", "role": "employee"})
    assert emp.status_code == 201
    h = login(client, "e@acme.com", "supersecret1")
    assert client.get(f"{API}/account/support-access", headers=h).status_code == 403
    assert client.get(f"{API}/account/plan", headers=h).status_code == 403


def test_a_support_session_ends_when_asked_expires_or_the_operator_loses_access(client):
    ops = make_operator(client)
    company(client, "alice@acme.com", "Acme")
    oid = org_id(client, "Acme")

    s1 = start_view(client, ops, oid)
    assert client.get(f"{API}/leads", headers=bearer(s1["token"])).status_code == 200
    assert client.post(f"{P}/view-sessions/{s1['session_id']}/end", headers=ops).status_code == 204
    assert client.get(f"{API}/leads", headers=bearer(s1["token"])).status_code == 401  # ended

    s2 = start_view(client, ops, oid)
    with client.session_factory() as db:  # the clock runs out (the row says so even if the token were still valid)
        row = db.get(SupportSession, uuid.UUID(s2["session_id"]))
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    assert client.get(f"{API}/leads", headers=bearer(s2["token"])).status_code == 401

    s3 = start_view(client, ops, oid)
    assert client.get(f"{API}/leads", headers=bearer(s3["token"])).status_code == 200
    with client.session_factory() as db:  # demoted from the command line: every open session dies at once
        db.scalar(select(Profile).where(Profile.email == "ops@nexora-ops.com")).is_platform_admin = False
        db.commit()
    assert client.get(f"{API}/leads", headers=bearer(s3["token"])).status_code == 401


def test_a_forged_or_borrowed_support_token_is_refused(client):
    ops = make_operator(client)
    owner = company(client, "alice@acme.com", "Acme")
    other = company(client, "bob@globex.com", "Globex")
    s = start_view(client, ops, org_id(client, "Acme"))
    soon = datetime.now(timezone.utc) + timedelta(minutes=5)
    with client.session_factory() as db:
        bob = db.scalar(select(Profile).where(Profile.email == "bob@globex.com"))
        bob_id = str(bob.id)
    # someone else's id with a real session id
    assert client.get(f"{API}/leads", headers=bearer(create_support_token(bob_id, s["session_id"], soon))).status_code == 401
    # a session id that does not exist
    with client.session_factory() as db:
        ops_id = str(db.scalar(select(Profile.id).where(Profile.email == "ops@nexora-ops.com")))
    assert client.get(f"{API}/leads", headers=bearer(create_support_token(ops_id, str(uuid.uuid4()), soon))).status_code == 401
    # an ordinary login token is not a support token, and a support token is not an ordinary one
    assert client.get(f"{P}/overview", headers=bearer(s["token"])).status_code == 401
    assert client.get(f"{API}/leads", headers=other).status_code == 200 and owner


def test_every_support_request_is_logged_without_customer_data(client):
    ops = make_operator(client)
    acme = company(client, "alice@acme.com", "Acme")
    lead(client, acme, "Confidential Name")
    s = start_view(client, ops, org_id(client, "Acme"))
    sup = bearer(s["token"])
    client.get(f"{API}/leads", headers=sup, params={"q": "Confidential"})
    client.get(f"{API}/auth/me", headers=sup)
    client.post(f"{API}/leads", headers=sup, json={"name": "Blocked"})  # refused before it is logged: no body is ever stored
    log = client.get(f"{P}/audit", headers=ops, params={"include_requests": True, "limit": 100}).json()["items"]
    reqs = [e for e in log if e["action"] == "support.request"]
    assert {(r["details"]["method"], r["details"]["path"]) for r in reqs} == {("GET", f"{API}/leads"), ("GET", f"{API}/auth/me")}
    assert "Confidential" not in str(log) and "Blocked" not in str(log)  # paths only: no query strings, no bodies
    quiet = client.get(f"{P}/audit", headers=ops).json()["items"]  # by default the page views are left out
    assert all(e["action"] != "support.request" for e in quiet)
    assert {"support.view_started"} <= {e["action"] for e in quiet}


def test_audit_log_can_be_filtered_by_company(client):
    ops = make_operator(client)
    company(client, "alice@acme.com", "Acme")
    company(client, "bob@globex.com", "Globex")
    start_view(client, ops, org_id(client, "Acme"))
    start_view(client, ops, org_id(client, "Globex"))
    only = client.get(f"{P}/audit", headers=ops, params={"company_id": str(org_id(client, "Acme"))}).json()
    assert only["total"] == 1 and only["items"][0]["organization_name"] == "Acme"


def test_the_session_itself_refuses_writes_on_any_database(client):
    """Belt and braces: even code that tried to write inside a support session would be stopped."""
    ops = make_operator(client)
    company(client, "alice@acme.com", "Acme")
    with client.session_factory() as db:
        make_read_only(db)
        db.add(Organization(name="Planted"))
        with pytest.raises(ReadOnlySession):
            db.flush()
        db.rollback()
        with pytest.raises(ReadOnlySession):
            db.execute(Organization.__table__.update().values(name="Hacked"))
        assert db.scalar(select(Organization.name).where(Organization.name == "Acme")) == "Acme"  # reads are fine
    assert ops


# ---------------------------------------------------------------- command line
def test_command_line_promotes_and_removes_platform_admins(client, monkeypatch, capsys):
    monkeypatch.setattr(cli, "SessionLocal", client.session_factory)
    signup(client, "ops@nexora-ops.com", "Nexora", "Ops Person")
    assert cli.main(["platform-admin", "list"]) == 0
    assert "No platform admins" in capsys.readouterr().out
    assert cli.main(["platform-admin", "add", "OPS@nexora-ops.com"]) == 0  # emails are not case sensitive
    out = capsys.readouterr().out
    assert "now a platform admin" in out and "two-factor" in out  # reminds you the console stays locked until 2FA is on
    assert cli.main(["platform-admin", "list"]) == 0
    assert "OFF" in capsys.readouterr().out
    assert cli.main(["platform-admin", "add", "nobody@nowhere.com"]) == 1
    assert cli.main(["platform-admin", "remove", "ops@nexora-ops.com"]) == 0
    with client.session_factory() as db:
        assert db.scalar(select(Profile.is_platform_admin).where(Profile.email == "ops@nexora-ops.com")) is False