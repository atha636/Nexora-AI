from datetime import datetime, timedelta, timezone

from tests.conftest import signup
from tests.test_tasks import hire, lead

PIN = {"title": "Revenue by city", "query": {"metric": "revenue", "group_by": "city", "period": "last_12_months"}}


def sale(client, h, amount, lid=None):
    when = (datetime.now(timezone.utc) - timedelta(days=40)).isoformat()
    r = client.post("/api/v1/sales", headers=h, json={"amount": amount, "sold_at": when, "lead_id": lid})
    assert r.status_code == 201, r.text


def test_query_result_includes_what_was_asked(client):
    h = signup(client)
    body = client.post("/api/v1/analytics/query", headers=h, json={"metric": "leads", "group_by": "city", "period": "last_3_months"}).json()
    assert body["query"] == {"metric": "leads", "group_by": "city", "period": "last_3_months", "compare_to_previous": False, "limit": 10}


def test_pin_list_runs_live_and_unpin(client):
    h = signup(client)
    lid = lead(client, h)
    client.patch(f"/api/v1/leads/{lid}", headers=h, json={"city": "Delhi"})
    sale(client, h, 1500, lid)
    r = client.post("/api/v1/pinned-charts", headers=h, json=PIN)
    assert r.status_code == 201, r.text
    pin = r.json()
    assert pin["mine"] is True and pin["shared"] is False and pin["error"] is None
    assert pin["result"]["rows"] == [{"label": "Delhi", "value": 1500.0}]
    sale(client, h, 500, lid)  # the chart follows the data: nothing was stored but the question
    items = client.get("/api/v1/pinned-charts", headers=h).json()["items"]
    assert [i["result"]["rows"][0]["value"] for i in items] == [2000.0]
    assert client.delete(f"/api/v1/pinned-charts/{pin['id']}", headers=h).status_code == 204
    assert client.get("/api/v1/pinned-charts", headers=h).json()["items"] == []


def test_only_validated_questions_can_be_pinned(client):
    h = signup(client)
    url = "/api/v1/pinned-charts"
    assert client.post(url, headers=h, json={**PIN, "title": "  "}).status_code == 422
    assert client.post(url, headers=h, json={**PIN, "title": "x" * 81}).status_code == 422
    assert client.post(url, headers=h, json={"title": "t", "query": {"metric": "DROP TABLE leads"}}).status_code == 422
    assert client.post(url, headers=h, json={"title": "t", "query": {"metric": "revenue", "sql": "select 1"}}).status_code == 422  # extra fields refused
    bad = {"title": "t", "query": {"metric": "revenue", "group_by": "status"}}  # valid pieces, nonsense together
    assert client.post(url, headers=h, json=bad).status_code == 422
    assert client.get(url, headers=h).json()["items"] == []


def test_pin_limit_per_person(client):
    h = signup(client)
    for i in range(12):
        assert client.post("/api/v1/pinned-charts", headers=h, json={**PIN, "title": f"c{i}"}).status_code == 201
    r = client.post("/api/v1/pinned-charts", headers=h, json=PIN)
    assert r.status_code == 422 and "12" in r.json()["detail"]


def test_private_until_a_manager_shares(client):
    owner = signup(client)
    _, emp = hire(client, owner, "e@acme.com")
    _, emp2 = hire(client, owner, "e2@acme.com")
    mine = client.post("/api/v1/pinned-charts", headers=emp, json=PIN).json()
    assert client.get("/api/v1/pinned-charts", headers=emp2).json()["items"] == []  # private
    assert client.delete(f"/api/v1/pinned-charts/{mine['id']}", headers=emp2).status_code == 404
    assert client.patch(f"/api/v1/pinned-charts/{mine['id']}", headers=emp2, json={"title": "x"}).status_code == 404
    assert client.post("/api/v1/pinned-charts", headers=emp, json={**PIN, "shared": True}).status_code == 403
    assert client.patch(f"/api/v1/pinned-charts/{mine['id']}", headers=emp, json={"shared": True}).status_code == 403
    shared = client.post("/api/v1/pinned-charts", headers=owner, json={**PIN, "title": "Team chart", "shared": True}).json()
    seen = client.get("/api/v1/pinned-charts", headers=emp2).json()["items"]
    assert [i["title"] for i in seen] == ["Team chart"] and seen[0]["mine"] is False
    assert client.delete(f"/api/v1/pinned-charts/{shared['id']}", headers=emp2).status_code == 403  # visible, but not theirs
    assert client.patch(f"/api/v1/pinned-charts/{shared['id']}", headers=emp2, json={"title": "x"}).status_code == 403
    assert client.delete(f"/api/v1/pinned-charts/{mine['id']}", headers=owner).status_code == 204  # a manager can remove it


def test_other_organizations_never_see_or_touch_pins(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    pin = client.post("/api/v1/pinned-charts", headers=a, json={**PIN, "shared": True}).json()
    assert client.get("/api/v1/pinned-charts", headers=b).json()["items"] == []
    assert client.delete(f"/api/v1/pinned-charts/{pin['id']}", headers=b).status_code == 404
    assert client.patch(f"/api/v1/pinned-charts/{pin['id']}", headers=b, json={"title": "x"}).status_code == 404


def test_numbers_are_computed_in_the_viewers_own_organization(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    sale(client, a, 9999)
    client.post("/api/v1/pinned-charts", headers=b, json={"title": "Total", "query": {"metric": "revenue"}})
    items = client.get("/api/v1/pinned-charts", headers=b).json()["items"]
    assert items[0]["result"]["total"] == 0  # A's sale never appears in B's chart


def test_a_saved_question_that_stops_validating_shows_an_error_not_a_crash(client):
    h = signup(client)
    pin = client.post("/api/v1/pinned-charts", headers=h, json=PIN).json()
    from app.db.models import PinnedChart

    with client.session_factory() as db:
        p = db.get(PinnedChart, __import__("uuid").UUID(pin["id"]))
        p.query = {"metric": "retired_metric"}
        db.commit()
    item = client.get("/api/v1/pinned-charts", headers=h).json()["items"][0]
    assert item["result"] is None and "no longer valid" in item["error"]


def test_pinning_is_logged_and_the_title_is_trimmed(client):
    h = signup(client)
    pin = client.post("/api/v1/pinned-charts", headers=h, json={**PIN, "title": "  Sales by city  "}).json()
    assert pin["title"] == "Sales by city"
    acts = client.get("/api/v1/activity", headers=h).json()
    assert "chart.pinned" in [a["action"] for a in (acts["items"] if isinstance(acts, dict) else acts)]