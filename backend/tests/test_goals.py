import uuid
from datetime import datetime, timezone
from decimal import Decimal

from app.db.models import Organization, Sale, SalesGoal
from app.services.goals import current_month, progress, shift_month
from tests.conftest import login, signup

THIS = current_month()
NEXT = shift_month(THIS, 1)
PAST = shift_month(THIS, -1)
NOW = datetime(2026, 11, 15, 12, tzinfo=timezone.utc)  # about the middle of November


def hire(client, owner, email, role="employee"):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": email.split("@")[0].title(), "password": "supersecret1", "role": role})
    assert r.status_code == 201, r.text
    return r.json()["id"], login(client, email, "supersecret1")


def goal(client, h, **kw):
    return client.post("/api/v1/goals", headers=h, json={"month": THIS, "target": 1000, **kw})


def sell(client, h, amount, who=None, **kw):
    r = client.post("/api/v1/sales", headers=h, json={"amount": amount, **({"salesperson_id": who} if who else {}), **kw})
    assert r.status_code == 201, r.text


def inbox(client, h):
    r = client.get("/api/v1/notifications", headers=h).json()
    return [i for i in (r["items"] if isinstance(r, dict) else r) if i["kind"] == "goal.achieved"]


def g(target, month="2026-11", metric="revenue", person=None):
    return SalesGoal(id=uuid.uuid4(), organization_id=uuid.uuid4(), month=month, metric=metric, target=Decimal(str(target)), salesperson_id=person)


# ---------------------------------------------------------------- progress maths (pure)
def test_on_track_behind_and_achieved_mid_month():
    # 15 Nov 12:00 is about 47% of the way through November, so the pace line is about 47% of the target.
    on = progress(g(1000), 500, None, can_edit=True, now=NOW)
    assert on.status == "on_track" and 450 < on.expected_by_now < 500 and on.pct == 50.0 and on.remaining == 500
    assert on.projected and 1000 < on.projected < 1150 and on.days_left == 15
    assert progress(g(1000), 200, None, can_edit=True, now=NOW).status == "behind"
    done = progress(g(1000), 1300, None, can_edit=True, now=NOW)
    assert (done.status, done.pct, done.remaining) == ("achieved", 130.0, 0)  # over target is shown, not capped


def test_within_ten_percent_of_pace_counts_as_on_track():
    exp = progress(g(1000), 0, None, can_edit=True, now=NOW).expected_by_now
    assert progress(g(1000), exp * 0.91, None, can_edit=True, now=NOW).status == "on_track"
    assert progress(g(1000), exp * 0.85, None, can_edit=True, now=NOW).status == "behind"


def test_past_future_and_very_early():
    assert progress(g(1000, "2026-10"), 1000, None, can_edit=False, now=NOW).status == "achieved"
    missed = progress(g(1000, "2026-10"), 400, None, can_edit=False, now=NOW)
    assert (missed.status, missed.expected_by_now, missed.projected, missed.days_left) == ("missed", None, None, None)
    up = progress(g(1000, "2027-01"), 0, None, can_edit=False, now=NOW)
    assert (up.status, up.projected) == ("upcoming", None)
    early = progress(g(1000), 50, None, can_edit=False, now=datetime(2026, 11, 1, 6, tzinfo=timezone.utc))
    assert early.projected is None  # a few hours in is too early to project
    assert early.status == "on_track"  # ...and too early to call anyone behind
    assert progress(g(1000), 0, None, can_edit=False, now=datetime(2026, 11, 4, tzinfo=timezone.utc)).status == "behind"  # 10% in: now it counts


def test_month_helpers():
    assert shift_month("2026-12", 1) == "2027-01" and shift_month("2026-01", -1) == "2025-12" and shift_month("2026-05", 12) == "2027-05"


# ---------------------------------------------------------------- API
def test_manager_sets_goals_and_everyone_sees_progress(client):
    owner = signup(client)
    eve_id, eve = hire(client, owner, "eve@a.com")
    assert goal(client, owner).status_code == 201  # team revenue goal
    assert goal(client, owner, salesperson_id=eve_id, target=400).status_code == 201
    assert goal(client, owner, metric="deals", target=5).status_code == 201
    sell(client, owner, 300, eve_id)
    sell(client, owner, 200)  # credited to the owner
    for who in (owner, eve):
        rows = client.get("/api/v1/goals", headers=who).json()
        assert [(r["salesperson_name"], r["metric"]) for r in rows] == [(None, "deals"), (None, "revenue"), ("Eve", "revenue")]
        by = {(r["salesperson_id"], r["metric"]): r for r in rows}
        team = by[(None, "revenue")]
        assert team["actual"] == 500.0 and team["pct"] == 50.0 and team["remaining"] == 500.0
        assert by[(eve_id, "revenue")]["actual"] == 300.0 and by[(None, "deals")]["actual"] == 2
    assert client.get("/api/v1/goals", headers=eve).json()[0]["can_edit"] is False
    assert client.get("/api/v1/goals", headers=owner).json()[0]["can_edit"] is True


def test_only_managers_change_goals(client):
    owner = signup(client)
    _, eve = hire(client, owner, "eve@a.com")
    _, mo = hire(client, owner, "mo@a.com", "manager")
    assert goal(client, eve).status_code == 403
    gid = goal(client, mo).json()["id"]
    assert client.patch(f"/api/v1/goals/{gid}", headers=eve, json={"target": 5}).status_code == 403
    assert client.delete(f"/api/v1/goals/{gid}", headers=eve).status_code == 403
    assert client.patch(f"/api/v1/goals/{gid}", headers=mo, json={"target": 2500}).json()["target"] == 2500.0
    assert client.delete(f"/api/v1/goals/{gid}", headers=mo).status_code == 204
    assert client.get("/api/v1/goals", headers=mo).json() == []
    assert client.get("/api/v1/goals").status_code in (401, 403)


def test_validation(client):
    h = signup(client)
    assert goal(client, h, target=0).status_code == 422
    assert goal(client, h, target=-5).status_code == 422
    assert goal(client, h, target=1e12).status_code == 422
    assert goal(client, h, month="2026-13").status_code == 422
    assert goal(client, h, month="next month").status_code == 422
    assert goal(client, h, metric="profit").status_code == 422
    assert "this month or a later" in goal(client, h, month=PAST).json()["detail"]
    assert goal(client, h, month=shift_month(THIS, 13)).status_code == 422
    assert goal(client, h, month=shift_month(THIS, 12)).status_code == 201
    assert goal(client, h, salesperson_id=str(uuid.uuid4())).status_code == 422  # not a member
    assert client.get("/api/v1/goals?month=2026-13", headers=h).status_code == 422


def test_one_goal_per_month_measure_and_person(client):
    h = signup(client)
    me = client.get("/api/v1/auth/me", headers=h).json()
    my_id = (me.get("user") or me)["id"]
    assert goal(client, h).status_code == 201
    assert goal(client, h).status_code == 409  # a second team revenue goal
    assert goal(client, h, metric="deals").status_code == 201  # a different measure is fine
    assert goal(client, h, month=NEXT).status_code == 201  # a different month is fine
    assert goal(client, h, salesperson_id=my_id).status_code == 201
    assert goal(client, h, salesperson_id=my_id).status_code == 409


def test_goals_are_per_organization(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    gid = goal(client, a).json()["id"]
    sell(client, a, 100)
    assert client.get("/api/v1/goals", headers=b).json() == []
    assert client.patch(f"/api/v1/goals/{gid}", headers=b, json={"target": 1}).status_code == 404
    assert client.delete(f"/api/v1/goals/{gid}", headers=b).status_code == 404
    other = client.get("/api/v1/auth/me", headers=b).json()
    assert goal(client, a, salesperson_id=(other.get("user") or other)["id"]).status_code == 422  # not in A's organization
    assert goal(client, b).json()["actual"] == 0.0  # B's goal does not count A's sales


def test_reaching_a_team_goal_notifies_everyone_once(client):
    owner = signup(client)
    _, eve = hire(client, owner, "eve@a.com")
    goal(client, owner, target=100)
    sell(client, owner, 60)
    assert inbox(client, eve) == []  # not there yet
    sell(client, owner, 50)
    assert len(inbox(client, eve)) == 1 and len(inbox(client, owner)) == 1
    assert inbox(client, eve)[0]["link"] == "/goals" and "team reached" in inbox(client, eve)[0]["title"]
    sell(client, owner, 500)
    assert len(inbox(client, eve)) == 1  # announced once, not on every later sale


def test_reaching_a_personal_goal_tells_the_person_and_managers_only(client):
    owner = signup(client)
    eve_id, eve = hire(client, owner, "eve@a.com")
    _, ann = hire(client, owner, "ann@a.com")
    _, mo = hire(client, owner, "mo@a.com", "manager")
    goal(client, owner, salesperson_id=eve_id, target=100)
    sell(client, owner, 100, eve_id)
    assert len(inbox(client, eve)) == 1 and len(inbox(client, mo)) == 1 and len(inbox(client, owner)) == 1
    assert inbox(client, ann) == []  # a colleague's personal result is not broadcast
    assert "Eve reached their" in inbox(client, mo)[0]["title"]


def test_sales_for_someone_else_do_not_trigger_a_personal_goal(client):
    owner = signup(client)
    eve_id, eve = hire(client, owner, "eve@a.com")
    goal(client, owner, salesperson_id=eve_id, target=100)
    sell(client, owner, 500)  # credited to the owner
    assert inbox(client, eve) == []


def test_changing_the_target_allows_a_new_announcement(client):
    owner = signup(client)
    gid = goal(client, owner, target=100).json()["id"]
    sell(client, owner, 100)
    assert len(inbox(client, owner)) == 1
    client.patch(f"/api/v1/goals/{gid}", headers=owner, json={"target": 300})
    sell(client, owner, 50)
    assert len(inbox(client, owner)) == 1  # 150 of 300: no new announcement
    sell(client, owner, 200)
    assert len(inbox(client, owner)) == 2


def test_past_months_are_final_and_back_dated_sales_count_for_their_month(client):
    owner = signup(client)
    with client.session_factory() as db:
        oid = db.query(Organization).first().id
        db.add(SalesGoal(organization_id=oid, month=PAST, metric="revenue", target=Decimal("100")))
        db.commit()
        gid = str(db.query(SalesGoal).first().id)
    assert client.patch(f"/api/v1/goals/{gid}", headers=owner, json={"target": 5}).status_code == 422
    y, m = (int(x) for x in PAST.split("-"))
    sell(client, owner, 120, sold_at=datetime(y, m, 5, tzinfo=timezone.utc).isoformat())
    assert len(inbox(client, owner)) == 1  # a back-dated sale can complete last month's goal
    row = client.get(f"/api/v1/goals?month={PAST}", headers=owner).json()[0]
    assert row["status"] == "achieved" and row["actual"] == 120.0 and row["can_edit"] is True
    assert client.delete(f"/api/v1/goals/{gid}", headers=owner).status_code == 204  # but it can still be removed


def test_goal_changes_are_logged(client):
    h = signup(client)
    gid = goal(client, h).json()["id"]
    client.patch(f"/api/v1/goals/{gid}", headers=h, json={"target": 9})
    client.delete(f"/api/v1/goals/{gid}", headers=h)
    feed = client.get("/api/v1/dashboard/overview", headers=h).json()["recent_activity"]
    assert {"Sales goal set", "Sales goal changed", "Sales goal removed"} <= {a["summary"].split(":")[0] for a in feed}