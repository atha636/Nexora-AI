"""Quotes and invoices: arithmetic, the status flow, the sale it records, and who can see what."""

from datetime import date, timedelta

from tests.test_documents import team_member
from tests.test_emails import make_lead, signup

API = "/api/v1/quotes"
ITEMS = [{"description": "Setup", "quantity": 1, "unit_price": 1000}, {"description": "Seats", "quantity": 3, "unit_price": 333.33}]


def make(client, h, lead=None, **kw):
    lead = lead or make_lead(client, h, name="Priya Shah", email="priya@example.com", company="Zen Co")
    r = client.post(API, headers=h, json={"lead_id": lead["id"], "title": "Website", "items": ITEMS, "tax_percent": 18} | kw)
    assert r.status_code == 201, r.text
    return r.json(), lead


def act(client, h, q, step, **body):
    return client.post(f"{API}/{q['id']}/{step}", headers=h, json=body)


def sales(client, h, lead):
    return client.get("/api/v1/sales", headers=h, params={"lead_id": lead["id"]}).json()


def test_server_works_out_the_totals(client):
    h = signup(client)
    q, _ = make(client, h)
    assert q["number"] == "Q-0001" and q["status"] == "draft" and q["customer_company"] == "Zen Co"
    assert (q["subtotal"], q["tax"], q["total"]) == (1999.99, 360.0, 2359.99)
    assert [i["amount"] for i in q["items"]] == [1000.0, 999.99]
    assert make(client, h)[0]["number"] == "Q-0002"


def test_bad_input_is_refused(client):
    h = signup(client)
    lead = make_lead(client, h)
    base = {"lead_id": lead["id"], "title": "T", "items": ITEMS}
    for bad in (
        {"items": []},
        {"items": [{"description": "x", "quantity": 0, "unit_price": 1}]},
        {"items": [{"description": "x", "quantity": 1, "unit_price": -1}]},
        {"items": [{"description": "x", "quantity": 1, "unit_price": 0}]},  # nothing to charge
        {"items": [{"description": "x", "quantity": 1_000_000, "unit_price": 1_000_000}]},  # too large
        {"tax_percent": 101},
        {"total": 1},  # totals are never taken from the client
    ):
        assert client.post(API, headers=h, json=base | bad).status_code == 422, bad


def test_accepting_records_the_sale_before_tax_exactly_once(client):
    h = signup(client)
    q, lead = make(client, h)
    assert act(client, h, q, "send").json()["status"] == "sent"
    assert sales(client, h, lead) == []
    done = act(client, h, q, "accept").json()
    assert done["status"] == "accepted" and done["sale_recorded"] is True
    assert [s["amount"] for s in sales(client, h, lead)] == [1999.99]
    assert client.get(f"/api/v1/leads/{lead['id']}", headers=h).json()["status"] == "won"
    assert act(client, h, q, "accept").status_code == 409
    assert len(sales(client, h, lead)) == 1
    timeline = client.get(f"/api/v1/leads/{lead['id']}/activity", headers=h).json()
    assert {"quote.created", "quote.sent", "quote.accepted"} <= {e["action"] for e in timeline}


def test_accepting_without_recording_a_sale(client):
    h = signup(client)
    q, lead = make(client, h)
    assert act(client, h, q, "accept", record_sale=False).json()["sale_recorded"] is False
    assert sales(client, h, lead) == []


def test_only_drafts_change_and_reopening_allows_edits(client):
    h = signup(client)
    q, _ = make(client, h)
    body = {"title": "New", "items": ITEMS[:1]}
    assert client.put(f"{API}/{q['id']}", headers=h, json=body).json()["total"] == 1000.0
    act(client, h, q, "send")
    assert client.put(f"{API}/{q['id']}", headers=h, json=body).status_code == 409
    assert client.delete(f"{API}/{q['id']}", headers=h).status_code == 409
    assert act(client, h, q, "reopen").json()["status"] == "draft"
    assert client.delete(f"{API}/{q['id']}", headers=h).status_code == 204


def test_invoice_and_payment(client):
    h = signup(client)
    q, _ = make(client, h)
    assert act(client, h, q, "invoice").status_code == 409  # not accepted yet
    assert act(client, h, q, "paid").status_code == 409
    act(client, h, q, "accept")
    past = (date.today() - timedelta(days=2)).isoformat()
    assert act(client, h, q, "invoice", due_date=past).status_code == 422
    inv = act(client, h, q, "invoice", due_date=(date.today() + timedelta(days=7)).isoformat()).json()
    assert inv["invoice_number"] == "INV-0001" and inv["overdue"] is False
    assert act(client, h, q, "invoice").status_code == 409
    listing = client.get(API, headers=h, params={"show": "unpaid"}).json()
    assert listing["unpaid_total"] == 2359.99 and len(listing["items"]) == 1
    assert act(client, h, q, "paid").json()["paid_at"]
    assert client.get(API, headers=h).json()["unpaid_total"] == 0
    assert client.delete(f"{API}/{q['id']}/paid", headers=h).json()["paid_at"] is None
    # invoice numbers count on their own, without gaps
    second, _ = make(client, h)
    act(client, h, second, "accept")
    assert act(client, h, second, "invoice").json()["invoice_number"] == "INV-0002"


def test_business_details_are_remembered(client):
    h = signup(client)
    assert client.get(f"{API}/defaults", headers=h).json() == {"seller_details": "", "tax_percent": 0}
    make(client, h, seller_details="Acme, Delhi\nGSTIN 07ABC")
    assert client.get(f"{API}/defaults", headers=h).json() == {"seller_details": "Acme, Delhi\nGSTIN 07ABC", "tax_percent": 18}


def test_another_company_sees_nothing(client):
    a, b = signup(client), signup(client, email="b@o.com", org="Other", name="Bob")
    q, lead = make(client, a)
    assert client.get(f"{API}/{q['id']}", headers=b).status_code == 404
    assert client.get(API, headers=b).json()["items"] == []
    assert client.get(API, headers=b, params={"lead_id": lead["id"]}).status_code == 404
    assert client.post(API, headers=b, json={"lead_id": lead["id"], "title": "x", "items": ITEMS}).status_code == 404
    for step in ("send", "accept", "decline", "reopen", "invoice", "paid"):
        assert act(client, b, q, step).status_code == 404, step
    assert make(client, b)[0]["number"] == "Q-0001"  # each company numbers its own


def test_limited_lead_access_limits_quotes(client):
    owner = signup(client)
    assert client.put("/api/v1/roles/employee-scope", headers=owner, json={"scope": "own"}).status_code in (200, 204)
    emp = team_member(client, owner, "employee")
    q, _ = make(client, owner)
    assert client.get(API, headers=emp).json()["items"] == []
    assert client.get(f"{API}/{q['id']}", headers=emp).status_code == 404
    assert act(client, emp, q, "accept").status_code == 404


def test_a_quote_outlives_its_lead(client):
    h = signup(client)
    q, lead = make(client, h)
    assert client.delete(f"/api/v1/leads/{lead['id']}", headers=h).status_code == 204
    after = client.get(f"{API}/{q['id']}", headers=h).json()
    assert after["lead_id"] is None and after["customer_name"] == "Priya Shah"
    assert act(client, h, after, "accept").json()["sale_recorded"] is True
