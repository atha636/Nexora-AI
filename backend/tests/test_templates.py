import uuid

from tests.conftest import login, signup

URL = "/api/v1/email-templates"
EMAIL = {"name": "Follow up", "kind": "email", "subject": "Hello {{first_name}}", "body": "Hi {{first_name}}, I'm {{my_name}} from {{org_name}}. How is {{company}} in {{city}}?"}
WA = {"name": "Quick WhatsApp", "kind": "whatsapp", "subject": "", "body": "Hi {{first_name}}, this is {{my_name}}. Free for a quick call?"}


def hire(client, owner, email, role="employee"):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": email.split("@")[0].title(), "password": "supersecret1", "role": role})
    assert r.status_code == 201, r.text
    return r.json()["id"], login(client, email, "supersecret1")


def lead(client, h, **kw):
    r = client.post("/api/v1/leads", headers=h, json={"name": "Priya Sharma", "email": "priya@x.com", **kw})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def make(client, h, **kw):
    return client.post(URL, headers=h, json={**EMAIL, **kw})


# ---------------------------------------------------------------- saving
def test_meta_lists_the_placeholders(client):
    h = signup(client)
    m = client.get(URL + "/meta", headers=h).json()
    assert set(m["placeholders"]) == {"first_name", "lead_name", "company", "city", "my_name", "org_name"} and m["whatsapp_max"] == 1000


def test_create_list_and_both_kinds(client):
    h = signup(client)
    assert client.get(URL, headers=h).json() == []
    a = make(client, h)
    assert a.status_code == 201 and a.json()["can_edit"] is True and a.json()["author_name"]
    assert make(client, h, **WA).status_code == 201
    assert [t["name"] for t in client.get(URL, headers=h).json()] == ["Follow up", "Quick WhatsApp"]  # alphabetical


def test_validation(client):
    h = signup(client)
    assert make(client, h, subject="").status_code == 422  # an email needs a subject
    assert make(client, h, subject="a\nb").status_code == 422
    assert make(client, h, name="  ").status_code == 422
    assert make(client, h, body="   ").status_code == 422
    assert make(client, h, body="x" * 5001).status_code == 422
    assert make(client, h, kind="sms").status_code == 422
    assert make(client, h, **{**WA, "subject": "Hi"}).status_code == 422  # WhatsApp has no subject
    assert make(client, h, **{**WA, "body": "x" * 1001}).status_code == 422
    assert client.post(URL, headers=h, json={**EMAIL, "is_admin": True}).status_code == 422  # unknown fields are refused
    bad = make(client, h, body="Hi {{compnay}}").json()  # a typo is caught now, not after sending
    assert "{{compnay}}" in str(bad) and "first_name" in str(bad)
    assert make(client, h, subject="Hi {{nme}}").status_code == 422
    assert make(client, h, body="Hi {{ first_name }}", name="Spaces ok").status_code == 201


def test_names_are_unique_ignoring_case_and_per_organization(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    assert make(client, a).status_code == 201
    assert make(client, a, name="follow UP").status_code == 409
    assert make(client, b).status_code == 201  # another organization may use the same name
    assert len(client.get(URL, headers=b).json()) == 1
    assert len(client.get(URL, headers=a).json()) == 1


def test_limit(client, monkeypatch):
    from app.api.v1 import email_templates

    monkeypatch.setattr(email_templates, "MAX_TEMPLATES", 2)
    h = signup(client)
    for i in range(2):
        assert make(client, h, name=f"T{i}").status_code == 201
    assert make(client, h, name="T3").status_code == 422


def test_who_can_change_a_template(client):
    owner = signup(client)
    _, eve = hire(client, owner, "eve@a.com")
    _, ann = hire(client, owner, "ann@a.com")
    _, mo = hire(client, owner, "mo@a.com", "manager")
    tid = make(client, eve).json()["id"]
    edit = {**EMAIL, "subject": "New subject"}
    assert client.put(f"{URL}/{tid}", headers=ann, json=edit).status_code == 403
    assert client.delete(f"{URL}/{tid}", headers=ann).status_code == 403
    assert {t["can_edit"] for t in client.get(URL, headers=ann).json()} == {False}
    assert client.put(f"{URL}/{tid}", headers=eve, json=edit).json()["subject"] == "New subject"
    assert client.put(f"{URL}/{tid}", headers=mo, json={**edit, "name": "Renamed"}).json()["name"] == "Renamed"
    assert client.delete(f"{URL}/{tid}", headers=mo).status_code == 204
    assert client.delete(f"{URL}/{tid}", headers=mo).status_code == 404
    assert client.get(URL).status_code in (401, 403)


def test_rename_to_an_existing_name_is_a_conflict(client):
    h = signup(client)
    make(client, h, name="One")
    two = make(client, h, name="Two").json()["id"]
    assert client.put(f"{URL}/{two}", headers=h, json={**EMAIL, "name": "one"}).status_code == 409
    assert client.put(f"{URL}/{two}", headers=h, json={**EMAIL, "name": "Two"}).status_code == 200  # keeping its own name is fine


# ---------------------------------------------------------------- filling in
def test_render_fills_placeholders_from_the_lead(client):
    h = signup(client)
    tid = make(client, h).json()["id"]
    lid = lead(client, h, company="Acme", city="Delhi", phone="98765 43210")
    r = client.post(f"{URL}/{tid}/render", headers=h, json={"lead_id": lid}).json()
    assert r["subject"] == "Hello Priya"
    assert r["body"].startswith("Hi Priya, I'm ") and "How is Acme in Delhi?" in r["body"] and "{{" not in r["body"]
    assert r["to_email"] == "priya@x.com" and r["phone"] == "98765 43210" and r["missing"] == []


def test_missing_details_get_a_fallback_and_a_warning_only_if_the_template_uses_them(client):
    h = signup(client)
    full = make(client, h).json()["id"]
    short = make(client, h, name="Short", subject="Hi", body="Hello {{first_name}}").json()["id"]
    lid = lead(client, h)  # no company, no city
    r = client.post(f"{URL}/{full}/render", headers=h, json={"lead_id": lid}).json()
    assert "How is your company in your city?" in r["body"] and r["missing"] == ["company", "city"]
    assert client.post(f"{URL}/{short}/render", headers=h, json={"lead_id": lid}).json()["missing"] == []


def test_data_that_looks_like_a_placeholder_is_never_expanded(client):
    h = signup(client)
    tid = make(client, h, subject="Hi {{lead_name}}", body="Dear {{lead_name}} at {{company}}").json()["id"]
    lid = lead(client, h, name="{{my_name}} {{org_name}}", company="{{city}}")
    r = client.post(f"{URL}/{tid}/render", headers=h, json={"lead_id": lid}).json()
    assert r["subject"] == "Hi {{my_name}} {{org_name}}" and r["body"] == "Dear {{my_name}} {{org_name}} at {{city}}"


def test_rendered_subject_is_cut_to_fit(client):
    h = signup(client)
    tid = make(client, h, subject="{{lead_name}} {{lead_name}} {{lead_name}}").json()["id"]
    lid = lead(client, h, name="N" * 100)
    assert len(client.post(f"{URL}/{tid}/render", headers=h, json={"lead_id": lid}).json()["subject"]) == 200


def test_whatsapp_templates_render_without_a_subject(client):
    h = signup(client)
    tid = make(client, h, **WA).json()["id"]
    r = client.post(f"{URL}/{tid}/render", headers=h, json={"lead_id": lead(client, h)}).json()
    assert r["subject"] == "" and r["body"].startswith("Hi Priya, this is ")


def test_other_organizations_cannot_use_or_see_anything(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    tid = make(client, a).json()["id"]
    lb = lead(client, b)
    assert client.get(URL, headers=b).json() == []
    assert client.post(f"{URL}/{tid}/render", headers=b, json={"lead_id": lb}).status_code == 404  # their template
    assert client.post(f"{URL}/{tid}/render", headers=a, json={"lead_id": lb}).status_code == 404  # their lead
    assert client.put(f"{URL}/{tid}", headers=b, json=EMAIL).status_code == 404
    assert client.delete(f"{URL}/{tid}", headers=b).status_code == 404
    assert client.post("/api/v1/emails/drafts/from-template", headers=b, json={"lead_id": lb, "template_id": tid}).status_code == 404
    assert client.post("/api/v1/emails/drafts/from-template", headers=a, json={"lead_id": lb, "template_id": tid}).status_code == 404
    assert client.post(f"{URL}/{tid}/render", headers=a, json={"lead_id": str(uuid.uuid4())}).status_code == 404


# ---------------------------------------------------------------- drafts from a template
def test_draft_from_template_is_a_normal_unsent_draft(client):
    h = signup(client)
    tid = make(client, h).json()["id"]
    lid = lead(client, h, company="Acme", city="Delhi")
    r = client.post("/api/v1/emails/drafts/from-template", headers=h, json={"lead_id": lid, "template_id": tid})
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["status"] == "draft" and d["ai_generated"] is False and d["to_email"] == "priya@x.com" and d["lead_name"] == "Priya Sharma"
    assert d["subject"] == "Hello Priya" and "Acme" in d["body"] and d["sent_at"] is None and d["approval_id"] is None
    listed = client.get("/api/v1/emails/drafts", headers=h).json()["items"]
    assert [x["id"] for x in listed] == [d["id"]]
    # it goes through the same approval gate as every other draft
    ap = client.post(f"/api/v1/emails/drafts/{d['id']}/request-approval", headers=h)
    assert ap.status_code in (200, 201)
    assert client.get(f"/api/v1/emails/drafts/{d['id']}", headers=h).json()["status"] == "pending_approval"


def test_a_whatsapp_template_cannot_become_an_email_draft(client):
    h = signup(client)
    tid = make(client, h, **WA).json()["id"]
    r = client.post("/api/v1/emails/drafts/from-template", headers=h, json={"lead_id": lead(client, h), "template_id": tid})
    assert r.status_code == 422 and "WhatsApp" in r.json()["detail"]


def test_activity_records_the_template_and_not_the_text(client):
    h = signup(client)
    tid = make(client, h, body="Secret pricing 4999 for {{first_name}}").json()["id"]
    client.post("/api/v1/emails/drafts/from-template", headers=h, json={"lead_id": lead(client, h), "template_id": tid})
    feed = client.get("/api/v1/dashboard/overview", headers=h).json()["recent_activity"]
    assert any(a["action"] == "template.created" for a in feed) and "4999" not in str(feed)


# ---------------------------------------------------------------- logging a call / message
def contact(client, h, lid, channel="call"):
    return client.post(f"/api/v1/leads/{lid}/contact", headers=h, json={"channel": channel})


def test_logging_a_contact_updates_the_lead_and_the_timeline(client):
    h = signup(client)
    lid = lead(client, h)
    before = client.get(f"/api/v1/leads/{lid}", headers=h).json()
    assert before["last_contacted_at"] is None and before["status"] == "new"
    assert contact(client, h, lid, "whatsapp").status_code == 204
    after = client.get(f"/api/v1/leads/{lid}", headers=h).json()
    assert after["last_contacted_at"] and after["status"] == "contacted"
    tl = client.get(f"/api/v1/leads/{lid}/activity", headers=h).json()
    events = tl["items"] if isinstance(tl, dict) else tl
    assert any(e["action"] == "lead.contacted" and "whatsapp" in str(e) for e in events)


def test_logging_a_contact_does_not_move_other_statuses(client):
    h = signup(client)
    lid = lead(client, h, status="qualified")
    contact(client, h, lid)
    assert client.get(f"/api/v1/leads/{lid}", headers=h).json()["status"] == "qualified"


def test_contact_log_validation_and_isolation(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    lid = lead(client, a)
    assert contact(client, a, lid, "carrier-pigeon").status_code == 422
    assert client.post(f"/api/v1/leads/{lid}/contact", headers=a, json={}).status_code == 422
    assert contact(client, b, lid).status_code == 404
    assert contact(client, a, str(uuid.uuid4())).status_code == 404
    assert client.post(f"/api/v1/leads/{lid}/contact", json={"channel": "call"}).status_code in (401, 403)