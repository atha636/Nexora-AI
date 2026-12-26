"""Recording sales from the app: marking a lead won, who may be credited, and undoing a mistake."""

from datetime import datetime, timedelta, timezone

from tests.conftest import signup
from tests.test_goals import hire

SALES = "/api/v1/sales"


def new_lead(client, h, **kw):
    r = client.post("/api/v1/leads", headers=h, json={"name": "Priya Sharma", **kw})
    assert r.status_code == 201, r.text
    return r.json()


def test_mark_won_records_revenue_and_moves_the_lead(client):
    h = signup(client)
    lead = new_lead(client, h)
    r = client.post(SALES, headers=h, json={"amount": 75000, "lead_id": lead["id"], "mark_won": True})
    assert r.status_code == 201, r.text
    assert client.get(f"/api/v1/leads/{lead['id']}", headers=h).json()["status"] == "won"
    assert [s["amount"] for s in client.get(f"{SALES}?lead_id={lead['id']}", headers=h).json()] == [75000.0]
    actions = [e["action"] for e in client.get(f"/api/v1/leads/{lead['id']}/activity", headers=h).json()]
    assert "lead.updated" in actions


def test_recording_without_mark_won_leaves_the_status(client):
    h = signup(client)
    lead = new_lead(client, h)
    assert client.post(SALES, headers=h, json={"amount": 10, "lead_id": lead["id"]}).status_code == 201
    assert client.get(f"/api/v1/leads/{lead['id']}", headers=h).json()["status"] == "new"


def test_bad_amounts_and_dates_are_refused(client):
    h = signup(client)
    for amount in (0, -5, 0.001, 2_000_000_000):
        assert client.post(SALES, headers=h, json={"amount": amount}).status_code == 422, amount
    later = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
    assert client.post(SALES, headers=h, json={"amount": 10, "sold_at": later}).status_code == 422
    assert client.post(SALES, headers=h, json={"amount": 10, "mark_won": True}).status_code == 422


def test_the_lead_owner_is_credited_by_default(client):
    owner = signup(client)
    rep_id, rep = hire(client, owner, "rep@example.com")
    lead = new_lead(client, owner, assigned_to=rep_id)
    r = client.post(SALES, headers=owner, json={"amount": 500, "lead_id": lead["id"]})
    assert r.json()["salesperson_id"] == rep_id


def test_an_employee_cannot_credit_someone_unrelated(client):
    owner = signup(client)
    a_id, a = hire(client, owner, "a@example.com")
    b_id, _ = hire(client, owner, "b@example.com")
    assert client.post(SALES, headers=a, json={"amount": 5, "salesperson_id": b_id}).status_code == 403
    assert client.post(SALES, headers=a, json={"amount": 5, "salesperson_id": a_id}).status_code == 201
    assert client.post(SALES, headers=owner, json={"amount": 5, "salesperson_id": b_id}).status_code == 201


def test_only_managers_delete_sales(client):
    owner = signup(client)
    _, rep = hire(client, owner, "rep@example.com")
    sale = client.post(SALES, headers=rep, json={"amount": 900}).json()
    assert client.delete(f"{SALES}/{sale['id']}", headers=rep).status_code == 403
    assert client.delete(f"{SALES}/{sale['id']}", headers=owner).status_code == 204
    assert client.get(SALES, headers=owner).json() == []
    assert client.delete(f"{SALES}/{sale['id']}", headers=owner).status_code == 404


def test_another_company_cannot_see_or_delete(client):
    a = signup(client)
    b = signup(client, email="other@example.com")
    lead = new_lead(client, a)
    sale = client.post(SALES, headers=a, json={"amount": 100, "lead_id": lead["id"]}).json()
    assert client.get(f"{SALES}?lead_id={lead['id']}", headers=b).status_code == 404
    assert client.delete(f"{SALES}/{sale['id']}", headers=b).status_code == 404
    assert client.post(SALES, headers=b, json={"amount": 1, "lead_id": lead["id"], "mark_won": True}).status_code == 404
    assert client.get(SALES, headers=b).json() == []


def test_own_leads_only_people_do_not_see_other_sales(client):
    owner = signup(client)
    role = client.post("/api/v1/roles", headers=owner, json={"name": "Junior", "permissions": [], "lead_scope": "own"})
    assert role.status_code == 201, role.text
    rep_id, rep = hire(client, owner, "junior@example.com")
    assert client.patch(f"/api/v1/team/{rep_id}", headers=owner, json={"custom_role_id": role.json()["id"]}).status_code == 200
    mine = new_lead(client, owner, assigned_to=rep_id)
    theirs = new_lead(client, owner, name="Someone Else")
    client.post(SALES, headers=owner, json={"amount": 111, "lead_id": mine["id"]})
    client.post(SALES, headers=owner, json={"amount": 999, "lead_id": theirs["id"]})
    assert [s["amount"] for s in client.get(SALES, headers=rep).json()] == [111.0]
    assert client.get(f"{SALES}?lead_id={theirs['id']}", headers=rep).status_code == 404