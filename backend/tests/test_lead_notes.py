from tests.conftest import login, signup


def hire(client, owner, email, role="employee"):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": email.split("@")[0].title(), "password": "supersecret1", "role": role})
    assert r.status_code == 201, r.text
    return r.json()["id"], login(client, email, "supersecret1")


def lead(client, h, **kw):
    r = client.post("/api/v1/leads", headers=h, json={"name": "Priya Sharma", **kw})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def notes(client, h, lid):
    return client.get(f"/api/v1/leads/{lid}/notes", headers=h)


def inbox(client, h):
    r = client.get("/api/v1/notifications", headers=h).json()
    return r["items"] if isinstance(r, dict) else r


def test_add_and_list_notes(client):
    h = signup(client)
    lid = lead(client, h)
    assert notes(client, h, lid).json() == []
    r = client.post(f"/api/v1/leads/{lid}/notes", headers=h, json={"body": "  Called, wants a demo next week  "})
    assert r.status_code == 201, r.text
    n = r.json()
    assert n["body"] == "Called, wants a demo next week" and n["author_name"] and n["can_edit"] and n["can_delete"] and not n["pinned"]
    assert [x["id"] for x in notes(client, h, lid).json()] == [n["id"]]


def test_validation(client):
    h = signup(client)
    lid = lead(client, h)
    url = f"/api/v1/leads/{lid}/notes"
    assert client.post(url, headers=h, json={"body": "   "}).status_code == 422
    assert client.post(url, headers=h, json={"body": "x" * 2001}).status_code == 422
    assert client.post(url, headers=h, json={"body": "ok", "mentions": ["nope"]}).status_code == 422
    assert client.post(url, headers=h, json={}).status_code == 422


def test_mention_notifies_teammate_not_author_and_rejects_outsiders(client):
    owner = signup(client, "o@a.com", "A")
    eve_id, eve = hire(client, owner, "eve@a.com")
    other = signup(client, "x@b.com", "B")
    me = client.get("/api/v1/auth/me", headers=owner).json()
    my_id = me["user"]["id"] if "user" in me else me["id"]
    outsider_id = (client.get("/api/v1/auth/me", headers=other).json().get("user") or client.get("/api/v1/auth/me", headers=other).json())["id"]
    lid = lead(client, owner)
    url = f"/api/v1/leads/{lid}/notes"
    assert client.post(url, headers=owner, json={"body": "hi @X", "mentions": [outsider_id]}).status_code == 422  # another organization
    r = client.post(url, headers=owner, json={"body": "@Eve please call her", "mentions": [eve_id, eve_id, my_id]})
    assert r.status_code == 201 and {m["id"] for m in r.json()["mentions"]} == {eve_id, my_id}
    got = [i for i in inbox(client, eve) if i["kind"] == "note.mention"]
    assert len(got) == 1 and got[0]["link"] == f"/leads/{lid}" and "please call her" in got[0]["body"]
    assert not [i for i in inbox(client, owner) if i["kind"] == "note.mention"]  # the author is not told about themselves


def test_assignee_hears_about_notes_once(client):
    owner = signup(client)
    eve_id, eve = hire(client, owner, "eve@a.com")
    lid = lead(client, owner, assigned_to=eve_id)
    client.post(f"/api/v1/leads/{lid}/notes", headers=owner, json={"body": "fyi"})
    assert [i["kind"] for i in inbox(client, eve) if i["kind"].startswith("note.")] == ["note.added"]
    client.post(f"/api/v1/leads/{lid}/notes", headers=owner, json={"body": "@Eve", "mentions": [eve_id]})
    kinds = [i["kind"] for i in inbox(client, eve) if i["kind"].startswith("note.")]
    assert sorted(kinds) == ["note.added", "note.mention"]  # a mention does not also send "new note"


def test_edit_rules_and_new_mentions_only(client):
    owner = signup(client)
    eve_id, eve = hire(client, owner, "eve@a.com")
    mo_id, mo = hire(client, owner, "mo@a.com", "manager")
    lid = lead(client, owner)
    nid = client.post(f"/api/v1/leads/{lid}/notes", headers=eve, json={"body": "first", "mentions": [mo_id]}).json()["id"]
    url = f"/api/v1/leads/{lid}/notes/{nid}"
    assert client.patch(url, headers=mo, json={"body": "hijack"}).status_code == 403  # even a manager cannot rewrite someone's words
    assert client.patch(url, headers=owner, json={"body": "hijack"}).status_code == 403
    r = client.patch(url, headers=eve, json={"body": "second", "mentions": [mo_id, eve_id]})
    assert r.status_code == 200 and r.json()["body"] == "second" and r.json()["edited_at"]
    assert len([i for i in inbox(client, mo) if i["kind"] == "note.mention"]) == 1  # mo was already mentioned
    assert client.patch(url, headers=eve, json={"body": None}).status_code == 422  # a note cannot be blanked out


def test_pin_and_delete_permissions(client):
    owner = signup(client)
    eve_id, eve = hire(client, owner, "eve@a.com")
    ann_id, ann = hire(client, owner, "ann@a.com")
    mo_id, mo = hire(client, owner, "mo@a.com", "manager")
    lid = lead(client, owner)
    base = f"/api/v1/leads/{lid}/notes"
    a = client.post(base, headers=eve, json={"body": "eve's"}).json()["id"]
    b = client.post(base, headers=eve, json={"body": "newer"}).json()["id"]
    assert client.patch(f"{base}/{a}", headers=ann, json={"pinned": True}).status_code == 403
    assert client.patch(f"{base}/{a}", headers=mo, json={"pinned": True}).json()["pinned"] is True
    assert [n["id"] for n in notes(client, owner, lid).json()] == [a, b]  # pinned first
    assert client.delete(f"{base}/{a}", headers=ann).status_code == 403
    assert client.delete(f"{base}/{a}", headers=mo).status_code == 204  # a manager can remove it
    assert client.delete(f"{base}/{b}", headers=eve).status_code == 204  # an author can remove their own
    assert notes(client, owner, lid).json() == []
    assert client.delete(f"{base}/{b}", headers=eve).status_code == 404


def test_other_organizations_cannot_see_or_touch_notes(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    lid = lead(client, a)
    nid = client.post(f"/api/v1/leads/{lid}/notes", headers=a, json={"body": "secret plan"}).json()["id"]
    base = f"/api/v1/leads/{lid}/notes"
    assert notes(client, b, lid).status_code == 404
    assert client.post(base, headers=b, json={"body": "x"}).status_code == 404
    assert client.patch(f"{base}/{nid}", headers=b, json={"pinned": True}).status_code == 404
    assert client.delete(f"{base}/{nid}", headers=b).status_code == 404
    # A note id from one lead does not work under another lead of the same organization.
    other = lead(client, a, name="Someone Else")
    assert client.delete(f"/api/v1/leads/{other}/notes/{nid}", headers=a).status_code == 404
    assert client.get(base, headers=a).status_code == 200 and client.get(base).status_code in (401, 403)


def test_activity_logs_the_event_but_not_the_text(client):
    h = signup(client)
    lid = lead(client, h)
    client.post(f"/api/v1/leads/{lid}/notes", headers=h, json={"body": "bank details are 1234"})
    tl = client.get(f"/api/v1/leads/{lid}/activity", headers=h).json()
    note_events = [e for e in tl if e["action"] == "note.added"]
    assert len(note_events) == 1 and "1234" not in str(note_events)
    feed = client.get("/api/v1/dashboard/overview", headers=h).json()["recent_activity"]
    assert any(a["action"] == "note.added" and a["summary"].startswith("Note added") for a in feed)
    assert "1234" not in str(feed)


def test_deleting_a_lead_removes_its_notes(client):
    from app.db.models import LeadNote

    h = signup(client)
    keep, gone, bulk = lead(client, h, name="Keep"), lead(client, h, name="Gone"), lead(client, h, name="Bulk")
    for lid in (keep, gone, bulk):
        client.post(f"/api/v1/leads/{lid}/notes", headers=h, json={"body": "n"})
    assert client.delete(f"/api/v1/leads/{gone}", headers=h).status_code == 204
    assert client.post("/api/v1/leads/bulk-delete", headers=h, json={"ids": [bulk]}).status_code == 200
    with client.session_factory() as db:
        assert db.query(LeadNote).count() == 1


def test_note_limit_per_lead(client, monkeypatch):
    from app.api.v1 import lead_notes

    monkeypatch.setattr(lead_notes, "MAX_NOTES_PER_LEAD", 2)
    h = signup(client)
    lid = lead(client, h)
    for _ in range(2):
        assert client.post(f"/api/v1/leads/{lid}/notes", headers=h, json={"body": "n"}).status_code == 201
    assert client.post(f"/api/v1/leads/{lid}/notes", headers=h, json={"body": "n"}).status_code == 422