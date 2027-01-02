import uuid
from datetime import datetime, timedelta, timezone

from app.db.models import Base, Lead
from app.services.data_quality import (
    email_key,
    find_duplicates,
    issues_for,
    lead_references,
    name_key,
)
from tests.conftest import signup
from tests.test_tasks import hire

URL = "/api/v1/data-quality"


def mk(client, h, name, **kw):
    r = client.post("/api/v1/leads", headers=h, json={"name": name, **kw})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def merge(client, h, keep, others, path="/merge"):
    return client.post(f"{URL}{path}", headers=h, json={"keep_id": keep, "merge_ids": others})


# ---------- pure rules ----------
def L(**kw):
    base = dict(id=uuid.uuid4(), organization_id=uuid.uuid4(), name="Asha Rao", status="new", priority="medium",
                created_at=datetime(2026, 1, 1, tzinfo=timezone.utc))
    return Lead(**{**base, **kw})


def test_keys_normalise_case_accents_and_punctuation():
    assert email_key("  Asha@X.COM ") == "asha@x.com" and email_key("not-an-email") is None
    assert name_key("  José  O'Neil-Smith ") == "jose o neil smith" and name_key("Al") is None


def test_groups_by_email_phone_and_name_plus_company_with_confidence():
    a = L(name="Asha Rao", email="asha@x.com")
    b = L(name="A. Rao", email="ASHA@x.com")  # same email, different spelling of the name
    c = L(name="Ravi", phone="+91 98765-43210")
    d = L(name="Ravi K", phone="09876543210")  # same last 10 digits
    e = L(name="Meera Shah", company="Acme Ltd")
    f = L(name="meera  shah", company="ACME LTD")  # same name and company only
    g = L(name="Unrelated", email="u@x.com")
    groups = find_duplicates([a, b, c, d, e, f, g])
    by = {frozenset(l.name for l in x.leads): x for x in groups}
    assert set(by) == {frozenset({"Asha Rao", "A. Rao"}), frozenset({"Ravi", "Ravi K"}), frozenset({"Meera Shah", "meera  shah"})}
    assert by[frozenset({"Asha Rao", "A. Rao"})].confidence == "high"
    assert by[frozenset({"Meera Shah", "meera  shah"})].confidence == "medium"
    assert groups[-1].confidence == "medium"  # sure ones come first


def test_chained_matches_form_one_group_and_blank_values_never_match():
    a, b, c = L(name="One One", email="a@x.com"), L(name="Two Two", email="a@x.com", phone="9876543210"), L(name="Three", phone="9876543210")
    assert len(find_duplicates([a, b, c])) == 1 and len(find_duplicates([a, b, c])[0].leads) == 3
    blanks = [L(name="Aa Bb"), L(name="Cc Dd"), L(name="Ee Ff", email="", phone="")]
    assert find_duplicates(blanks) == []  # empty email/phone are not "the same"
    assert find_duplicates([L(name="Sam Lee"), L(name="Sam Lee")]) == []  # a name alone is not enough


def test_suggested_keep_prefers_progress_then_completeness_then_age():
    cold = L(name="Asha Rao", email="a@x.com", created_at=datetime(2025, 1, 1, tzinfo=timezone.utc))
    won = L(name="Asha Rao", email="a@x.com", status="won", created_at=datetime(2026, 1, 1, tzinfo=timezone.utc))
    assert find_duplicates([cold, won])[0].suggested_keep == won.id


def test_issue_rules():
    assert issues_for(L(email="a@x.com", city="Delhi", company="Acme", assigned_to=uuid.uuid4())) == []
    got = issues_for(L())
    assert got[0] == "no_contact" and {"no_city", "no_company", "unassigned"} <= set(got)
    assert "bad_email" in issues_for(L(email="nope"))
    assert "bad_phone" in issues_for(L(phone="12"))
    assert "bad_phone" not in issues_for(L(phone="+91 98765 43210"))


def test_every_table_that_points_at_a_lead_is_known_to_the_merge():
    """If a new table gets a lead_id, this fails until someone decides how a merge should treat it."""
    assert lead_references() == sorted([
        ("email_drafts", "lead_id"), ("lead_notes", "lead_id"), ("meetings", "lead_id"),
        ("quotes", "lead_id"), ("sales", "lead_id"), ("tasks", "lead_id"), ("workflow_executions", "lead_id"),
    ])
    for table, _ in lead_references():
        assert "organization_id" in Base.metadata.tables[table].c  # the merge only touches the caller's organization


# ---------- API ----------
def test_summary_and_issue_lists(client):
    h = signup(client)
    mk(client, h, "Complete Co", email="c@x.com", city="Delhi", company="Acme")
    mk(client, h, "No Contact")
    bad = mk(client, h, "Bad Mail", city="Pune")
    with client.session_factory() as db:  # the API refuses these, so this is what an old import could have left behind
        row = db.get(Lead, uuid.UUID(bad))
        row.email, row.phone = "oops", "12"
        db.commit()
    s = client.get(f"{URL}/summary", headers=h).json()
    assert s["total_leads"] == 3 and s["clean_leads"] == 0 and s["score_pct"] == 0.0  # all three are unassigned
    assert s["issue_counts"]["no_contact"] == 1 and s["issue_counts"]["bad_email"] == 1 and s["issue_counts"]["bad_phone"] == 1
    r = client.get(f"{URL}/issues?kind=bad_email", headers=h).json()
    assert r["total"] == 1 and r["items"][0]["name"] == "Bad Mail"
    assert client.get(f"{URL}/issues?kind=drop_table", headers=h).status_code == 422


def test_duplicates_listing(client):
    h = signup(client)
    a = mk(client, h, "Asha Rao", email="asha@x.com", phone="9876543210")
    b = mk(client, h, "Asha R", email="asha@x.com")
    mk(client, h, "Someone Else", email="s@x.com")
    r = client.get(f"{URL}/duplicates", headers=h).json()
    assert r["total"] == 1
    g = r["items"][0]
    assert {l["id"] for l in g["leads"]} == {a, b} and g["confidence"] == "high" and g["reasons"] == ["Same email"]
    assert g["suggested_keep_id"] == a  # more complete
    assert client.get(f"{URL}/summary", headers=h).json()["duplicate_leads"] == 2


def test_preview_changes_nothing_and_merge_moves_everything(client):
    h = signup(client)
    keep = mk(client, h, "Asha Rao", email="asha@x.com")
    dup = mk(client, h, "Asha R", email="asha@x.com", phone="9876543210", city="Delhi", company="Acme")
    client.post("/api/v1/tasks", headers=h, json={"title": "Call", "lead_id": dup})
    client.post(f"/api/v1/leads/{dup}/notes", headers=h, json={"body": "Likes email"})
    client.post("/api/v1/meetings", headers=h, json={"lead_id": dup, "title": "Demo", "starts_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()})
    client.post("/api/v1/sales", headers=h, json={"amount": 1000, "lead_id": dup})

    p = merge(client, h, keep, [dup], "/merge/preview")
    assert p.status_code == 200, p.text
    pv = p.json()
    assert pv["fills"] == {"phone": "9876543210", "company": "Acme", "city": "Delhi"}
    assert pv["fill_sources"]["phone"] == "Asha R"
    assert pv["moves"] == {"lead_notes": 1, "meetings": 1, "sales": 1, "tasks": 1}
    assert client.get(f"/api/v1/leads/{dup}", headers=h).status_code == 200  # a preview deletes nothing

    r = merge(client, h, keep, [dup])
    assert r.status_code == 200, r.text
    assert r.json()["merged"] == 1
    assert client.get(f"/api/v1/leads/{dup}", headers=h).status_code == 404
    kept = client.get(f"/api/v1/leads/{keep}", headers=h).json()
    assert kept["phone"] == "9876543210" and kept["city"] == "Delhi" and kept["company"] == "Acme"
    assert len(client.get(f"/api/v1/tasks?lead_id={keep}&state=all", headers=h).json()["items"]) == 1
    assert client.get(f"/api/v1/meetings?lead_id={keep}&state=all", headers=h).json()["total"] == 1
    assert len(client.get(f"/api/v1/leads/{keep}/notes", headers=h).json()) == 1
    acts = client.get(f"/api/v1/leads/{keep}/activity", headers=h).json()
    ev = next(a for a in acts if a["action"] == "lead.merged")
    assert ev["details"]["merged_names"] == ["Asha R"]
    assert "asha@x.com" not in str(ev["details"]) and "9876543210" not in str(ev["details"])  # no contact details in the log
    assert client.get(f"{URL}/duplicates", headers=h).json()["total"] == 0


def test_kept_values_win_and_conflicts_are_reported(client):
    h = signup(client)
    keep = mk(client, h, "Asha Rao", email="asha@x.com", city="Delhi")
    dup = mk(client, h, "Asha R", email="asha@x.com", city="Mumbai")
    pv = merge(client, h, keep, [dup], "/merge/preview").json()
    assert pv["fills"] == {} and pv["conflicts"] == [{"field": "city", "kept": "Delhi", "dropped": "Mumbai", "from": "Asha R"}]
    merge(client, h, keep, [dup])
    assert client.get(f"/api/v1/leads/{keep}", headers=h).json()["city"] == "Delhi"


def test_merge_rejects_bad_requests(client):
    h = signup(client)
    a, b = mk(client, h, "Asha Rao"), mk(client, h, "Ravi K")
    assert merge(client, h, a, [a]).status_code == 422  # can't merge a lead into itself
    assert merge(client, h, a, []).status_code == 422
    assert merge(client, h, a, [str(uuid.uuid4())]).status_code == 404
    assert merge(client, h, a, [str(uuid.uuid4()) for _ in range(10)]).status_code == 422
    assert merge(client, h, a, [b, b]).status_code == 200  # a repeated id is merged once
    assert client.get("/api/v1/leads", headers=h).json()["total"] == 1


def test_other_organizations_cannot_see_or_merge_my_leads(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    x, y = mk(client, a, "Asha Rao", email="a@x.com"), mk(client, a, "Asha R", email="a@x.com")
    bx = mk(client, b, "Own Lead")
    assert merge(client, b, bx, [y]).status_code == 404
    assert merge(client, b, bx, [y], "/merge/preview").status_code == 404
    assert merge(client, b, x, [bx]).status_code == 404
    assert client.get(f"{URL}/duplicates", headers=b).json()["total"] == 0
    assert client.get(f"{URL}/summary", headers=b).json()["total_leads"] == 1
    assert client.get(f"/api/v1/leads/{y}", headers=a).status_code == 200  # nothing of A's was touched


def test_a_duplicate_in_another_org_with_the_same_email_is_not_a_duplicate(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    mk(client, a, "Asha Rao", email="same@x.com")
    mk(client, b, "Asha Rao", email="same@x.com")
    assert client.get(f"{URL}/duplicates", headers=a).json()["total"] == 0


def test_only_people_who_may_delete_leads_can_merge(client):
    owner = signup(client)
    _, emp = hire(client, owner, "e@acme.com")
    a, b = mk(client, owner, "Asha Rao"), mk(client, owner, "Asha R")
    assert merge(client, emp, a, [b]).status_code == 403
    assert merge(client, emp, a, [b], "/merge/preview").status_code == 403
    assert client.get(f"{URL}/summary", headers=emp).status_code == 200  # looking is fine


def test_people_only_see_and_merge_leads_in_their_own_scope(client):
    owner = signup(client)
    role = client.post("/api/v1/roles", headers=owner, json={"name": "Cleaner", "permissions": ["leads.delete"], "lead_scope": "own"}).json()
    r = client.post("/api/v1/team", headers=owner, json={"email": "c@acme.com", "full_name": "Cleo", "password": "supersecret1", "role": "employee", "custom_role_id": role["id"]})
    assert r.status_code == 201, r.text
    from tests.conftest import login

    cleo = login(client, "c@acme.com", "supersecret1")
    mine = mk(client, owner, "Asha Rao", email="a@x.com", assigned_to=r.json()["id"])
    other = mk(client, owner, "Asha R", email="a@x.com")  # not assigned to Cleo
    assert client.get(f"{URL}/duplicates", headers=cleo).json()["total"] == 0  # the match is outside her scope
    assert client.get(f"{URL}/summary", headers=cleo).json()["total_leads"] == 1
    assert merge(client, cleo, mine, [other]).status_code == 404
    assert merge(client, cleo, mine, [other], "/merge/preview").status_code == 404
    assert client.get(f"/api/v1/leads/{other}", headers=owner).status_code == 200


def test_a_failure_halfway_through_a_merge_changes_nothing(client, monkeypatch):
    import pytest

    h = signup(client)
    keep, dup = mk(client, h, "Asha Rao", email="a@x.com"), mk(client, h, "Asha R", email="a@x.com", city="Delhi")
    client.post("/api/v1/tasks", headers=h, json={"title": "Call", "lead_id": dup})

    def boom(*a, **k):
        raise RuntimeError("database went away")

    monkeypatch.setattr("app.services.data_quality.delete", boom)  # fails after the records were moved and the gaps filled
    with pytest.raises(RuntimeError):
        merge(client, h, keep, [dup])
    monkeypatch.undo()
    assert client.get(f"/api/v1/leads/{dup}", headers=h).status_code == 200
    assert len(client.get(f"/api/v1/tasks?lead_id={dup}&state=all", headers=h).json()["items"]) == 1  # the task did not move
    assert client.get(f"/api/v1/leads/{keep}", headers=h).json()["city"] is None  # and nothing was filled in
    assert not any(a["action"] == "lead.merged" for a in client.get(f"/api/v1/leads/{keep}/activity", headers=h).json())