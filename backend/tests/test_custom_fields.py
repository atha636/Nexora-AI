"""Round V: each company's own lead fields."""

from tests.conftest import login, signup

API = "/api/v1"


def add(client, h, label, field_type="text", options=None, expect=201):
    body = {"label": label, "field_type": field_type}
    if options is not None:
        body["options"] = options
    r = client.post(f"{API}/custom-fields", headers=h, json=body)
    assert r.status_code == expect, r.text
    return r.json()


def owner(client):
    return signup(client, "o@acme.com", "Acme", "Olivia Owner")


def employee(client, h):
    client.post(f"{API}/team", headers=h, json={"email": "e@acme.com", "full_name": "Eli Emp", "password": "supersecret1", "role": "employee"})
    return login(client, "e@acme.com", "supersecret1")


def test_define_fields_with_stable_keys_and_order(client):
    h = owner(client)
    a = add(client, h, "Budget (INR)", "number")
    b = add(client, h, "Budget (INR)!", "number")  # same words: gets its own key
    c = add(client, h, "Property type", "select", ["Flat", "Villa", "flat"])
    assert (a["key"], b["key"], c["key"]) == ("budget_inr", "budget_inr_2", "property_type")
    assert c["options"] == ["Flat", "Villa"]  # duplicates ignored, case-insensitively
    assert [f["position"] for f in client.get(f"{API}/custom-fields", headers=h).json()] == [0, 1, 2]
    r = client.put(f"{API}/custom-fields/order", headers=h, json={"ids": [c["id"], a["id"], b["id"]]})
    assert [f["key"] for f in r.json()] == ["property_type", "budget_inr", "budget_inr_2"]
    assert client.put(f"{API}/custom-fields/order", headers=h, json={"ids": [a["id"]]}).status_code == 422


def test_field_rules(client):
    h = owner(client)
    add(client, h, "Pick", "select", None, expect=422)  # a choice field needs choices
    add(client, h, "Pick", "select", [], expect=422)
    f = add(client, h, "Note", "text", ["ignored"])
    assert f["options"] is None  # only choice fields keep choices
    add(client, h, "X", "colour", expect=422)
    assert client.patch(f"{API}/custom-fields/{f['id']}", headers=h, json={"field_type": "number"}).status_code == 422
    assert client.patch(f"{API}/custom-fields/{f['id']}", headers=h, json={"options": ["a"]}).status_code == 422
    r = client.patch(f"{API}/custom-fields/{f['id']}", headers=h, json={"label": "Remarks"})
    assert r.json()["label"] == "Remarks" and r.json()["key"] == "note"  # the key never changes


def test_at_most_twenty_fields(client):
    h = owner(client)
    for i in range(20):
        add(client, h, f"Field {i}")
    add(client, h, "One too many", expect=409)


def test_values_are_checked_and_saved_on_leads(client):
    h = owner(client)
    add(client, h, "Budget", "number")
    add(client, h, "Type", "select", ["Flat", "Villa"])
    add(client, h, "Renewal", "date")
    add(client, h, "VIP", "checkbox")
    add(client, h, "Notes", "text")
    good = {"budget": 5_000_000, "type": "Villa", "renewal": "2027-03-01", "vip": True, "notes": "  likes parks "}
    lead = client.post(f"{API}/leads", headers=h, json={"name": "Asha", "custom_data": good}).json()
    assert lead["custom_data"] == {**good, "notes": "likes parks"}
    assert client.get(f"{API}/leads/{lead['id']}", headers=h).json()["custom_data"]["type"] == "Villa"
    bad = [
        {"budget": "lots"}, {"budget": True}, {"type": "Castle"}, {"renewal": "01/03/2027"}, {"renewal": 5},
        {"vip": "yes"}, {"notes": "x" * 501}, {"nope": 1}, {"budget": 1e99},
    ]
    for payload in bad:
        r = client.post(f"{API}/leads", headers=h, json={"name": "Bad", "custom_data": payload})
        assert r.status_code == 422, payload
    assert client.get(f"{API}/leads", headers=h).json()["total"] == 1  # nothing half-saved


def test_update_merges_and_clears(client):
    h = owner(client)
    add(client, h, "Budget", "number")
    add(client, h, "Notes", "text")
    lead = client.post(f"{API}/leads", headers=h, json={"name": "Asha", "custom_data": {"budget": 10, "notes": "a"}}).json()
    r = client.patch(f"{API}/leads/{lead['id']}", headers=h, json={"custom_data": {"budget": 20}})
    assert r.json()["custom_data"] == {"budget": 20, "notes": "a"}  # what wasn't sent stays
    r = client.patch(f"{API}/leads/{lead['id']}", headers=h, json={"custom_data": {"notes": None}})
    assert r.json()["custom_data"] == {"budget": 20}
    r = client.patch(f"{API}/leads/{lead['id']}", headers=h, json={"custom_data": {"budget": ""}})
    assert r.json()["custom_data"] == {}
    assert client.patch(f"{API}/leads/{lead['id']}", headers=h, json={"custom_data": {"budget": "x"}}).status_code == 422
    # an ordinary edit leaves custom values alone
    client.patch(f"{API}/leads/{lead['id']}", headers=h, json={"custom_data": {"budget": 7}})
    assert client.patch(f"{API}/leads/{lead['id']}", headers=h, json={"city": "Delhi"}).json()["custom_data"] == {"budget": 7}
    changed = [e for e in client.get(f"{API}/leads/{lead['id']}/activity", headers=h).json() if e["action"] == "lead.updated"]
    assert any("custom_data" in e["details"]["changed"] for e in changed)


def test_deleting_a_field_hides_old_values_and_refuses_new_ones(client):
    h = owner(client)
    f = add(client, h, "Budget", "number")
    lead = client.post(f"{API}/leads", headers=h, json={"name": "Asha", "custom_data": {"budget": 5}}).json()
    assert client.delete(f"{API}/custom-fields/{f['id']}", headers=h).status_code == 204
    assert client.patch(f"{API}/leads/{lead['id']}", headers=h, json={"custom_data": {"budget": 6}}).status_code == 422
    assert client.delete(f"{API}/custom-fields/{f['id']}", headers=h).status_code == 404


def test_only_settings_managers_change_fields_but_everyone_reads_them(client):
    h = owner(client)
    add(client, h, "Budget", "number")
    e = employee(client, h)
    assert [f["key"] for f in client.get(f"{API}/custom-fields", headers=e).json()] == ["budget"]
    assert client.post(f"{API}/custom-fields", headers=e, json={"label": "Hack", "field_type": "text"}).status_code == 403
    fid = client.get(f"{API}/custom-fields", headers=e).json()[0]["id"]
    assert client.patch(f"{API}/custom-fields/{fid}", headers=e, json={"label": "x"}).status_code == 403
    assert client.delete(f"{API}/custom-fields/{fid}", headers=e).status_code == 403
    # but an employee can fill the values in
    r = client.post(f"{API}/leads", headers=e, json={"name": "Bo", "custom_data": {"budget": 3}})
    assert r.status_code == 201 and r.json()["custom_data"] == {"budget": 3}


def test_companies_cannot_see_or_use_each_others_fields(client):
    a = owner(client)
    b = signup(client, "o@globex.com", "Globex", "Gina Owner")
    fa = add(client, a, "Budget", "number")
    assert client.get(f"{API}/custom-fields", headers=b).json() == []
    assert client.patch(f"{API}/custom-fields/{fa['id']}", headers=b, json={"label": "x"}).status_code == 404
    assert client.delete(f"{API}/custom-fields/{fa['id']}", headers=b).status_code == 404
    r = client.post(f"{API}/leads", headers=b, json={"name": "Gus", "custom_data": {"budget": 1}})
    assert r.status_code == 422  # Globex has no "budget" field


def test_leads_without_values_still_work(client):
    h = owner(client)
    lead = client.post(f"{API}/leads", headers=h, json={"name": "Plain"}).json()
    assert lead["custom_data"] == {}