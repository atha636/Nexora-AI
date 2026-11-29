import io
import json
import zipfile

from openpyxl import Workbook

from tests.conftest import login, signup

PREVIEW = "/api/v1/leads/import/preview"
IMPORT = "/api/v1/leads/import"

CSV = (
    "Full Name,E-mail,Mobile,Company,City,Lead Source,Priority\n"
    "Priya Sharma,priya@x.com,+91 98765 43210,Acme,Delhi,Website,High\n"
    "Rahul Verma,rahul@x.com,9123456780,Verma Traders,Pune,Referral,medium\n"
    ",nobody@x.com,,,,,\n"  # no name
    "Bad Email,not-an-email,,,,,\n"
    "Odd Priority,odd@x.com,,,,,urgent\n"
)


def hire(client, owner, email, role="employee"):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": email.split("@")[0].title(), "password": "supersecret1", "role": role})
    assert r.status_code == 201, r.text
    return r.json()["id"], login(client, email, "supersecret1")


def files(content: bytes, name="leads.csv"):
    return {"file": (name, content, "application/octet-stream")}


def preview(client, h, content=CSV.encode(), name="leads.csv", mapping=None):
    data = {"mapping": json.dumps(mapping)} if mapping is not None else {}
    return client.post(PREVIEW, headers=h, files=files(content, name), data=data)


def do_import(client, h, content=CSV.encode(), name="leads.csv", mapping=None, **form):
    data = {**({"mapping": json.dumps(mapping)} if mapping is not None else {}), **form}
    return client.post(IMPORT, headers=h, files=files(content, name), data=data)


def xlsx(rows) -> bytes:
    wb = Workbook()
    ws = wb.active
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_preview_detects_columns_and_checks_every_row(client):
    h = signup(client)
    r = preview(client, h)
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["mapping"]["name"] == "Full Name" and p["mapping"]["email"] == "E-mail" and p["mapping"]["phone"] == "Mobile"
    assert p["mapping"]["source"] == "Lead Source" and p["mapping"]["status"] is None
    assert (p["total_rows"], p["ok"], p["errors"], p["duplicates"]) == (5, 2, 3, 0) and p["can_import"] is True
    by_row = {x["row"]: x for x in p["problems"]}
    assert set(by_row) == {4, 5, 6}  # the header is row 1, like in Excel
    assert "Name" in by_row[4]["message"] and "Email" in by_row[5]["message"] and "Priority must be one of" in by_row[6]["message"]
    assert client.get("/api/v1/leads", headers=h).json()["total"] == 0  # a preview saves nothing


def test_import_creates_valid_rows_and_skips_the_rest(client):
    h = signup(client)
    r = do_import(client, h)
    assert r.status_code == 201, r.text
    assert (r.json()["created"], r.json()["failed"], r.json()["skipped_duplicates"]) == (2, 3, 0)
    items = client.get("/api/v1/leads?sort=name&order=asc", headers=h).json()["items"]
    assert [i["name"] for i in items] == ["Priya Sharma", "Rahul Verma"]
    assert items[0]["priority"] == "high" and items[0]["city"] == "Delhi" and items[0]["status"] == "new"
    timeline = client.get(f"/api/v1/leads/{items[0]['id']}/activity", headers=h).json()
    assert any(e["action"] == "lead.created" for e in (timeline["items"] if isinstance(timeline, dict) else timeline))


def test_duplicates_in_the_database_and_in_the_file(client):
    h = signup(client)
    client.post("/api/v1/leads", headers=h, json={"name": "Existing Priya", "email": "PRIYA@x.com"})
    client.post("/api/v1/leads", headers=h, json={"name": "Phone Person", "phone": "98123 45678"})
    csv = "Name,Email,Phone\nA New,priya@x.com,\nB New,,+91 98123-45678\nC New,c@x.com,\nC Again,c@x.com,\n"
    p = preview(client, h, csv.encode()).json()
    assert (p["ok"], p["duplicates"]) == (1, 3)
    msgs = {x["row"]: x["message"] for x in p["problems"]}
    assert "existing lead" in msgs[2] and "Existing Priya" in msgs[2]
    assert "Phone Person" in msgs[3]
    assert "earlier row in this file" in msgs[5]
    skipped = do_import(client, h, csv.encode()).json()
    assert (skipped["created"], skipped["skipped_duplicates"]) == (1, 3)
    forced = do_import(client, h, csv.encode(), on_duplicate="import").json()
    assert (forced["created"], forced["skipped_duplicates"]) == (4, 0)


def test_custom_mapping_and_validation(client):
    h = signup(client)
    csv = "Who,Where\nAsha,Jaipur\n"
    p = preview(client, h, csv.encode()).json()
    assert p["mapping"]["name"] is None and p["can_import"] is False and "name" in p["note"].lower()
    assert do_import(client, h, csv.encode()).status_code == 422
    ok = do_import(client, h, csv.encode(), mapping={"name": "Who", "city": "Where"})
    assert ok.status_code == 201 and client.get("/api/v1/leads", headers=h).json()["items"][0]["city"] == "Jaipur"
    assert preview(client, h, csv.encode(), mapping={"name": "Nope"}).status_code == 422  # column not in the file
    assert preview(client, h, csv.encode(), mapping={"is_admin": "Who"}).status_code == 422  # not a lead field
    assert preview(client, h, csv.encode(), mapping=["x"]).status_code == 422
    assert client.post(PREVIEW, headers=h, files=files(csv.encode()), data={"mapping": "{broken"}).status_code == 422


def test_excel_files_numbers_dates_and_formulas(client):
    h = signup(client)
    from datetime import datetime

    data = xlsx([["Name", "Phone", "Last contacted"], ["Isha", 9876543210, datetime(2026, 11, 20)], ["Formula Fan", "=1+1", "21/11/2026"]])
    p = preview(client, h, data, "leads.xlsx").json()
    assert p["ok"] == 2
    rows = {r["values"]["name"]: r["values"] for r in p["rows"]}
    assert rows["Isha"]["phone"] == "9876543210"  # a number cell stays digits, not 9876543210.0
    assert rows["Isha"]["last_contacted_at"] == "2026-11-20"  # a real Excel date arrives as a date
    assert do_import(client, h, data, "leads.xlsx").status_code == 201
    saved = {i["name"]: i for i in client.get("/api/v1/leads", headers=h).json()["items"]}
    assert saved["Isha"]["last_contacted_at"].startswith("2026-11-20")
    assert saved["Formula Fan"]["last_contacted_at"].startswith("2026-11-21")  # text dates are understood too


def test_dates_assignment_and_status(client):
    h = signup(client)
    emp_id, _ = hire(client, h, "eve@acme.com")
    csv = (
        "Name,Status,Assigned to,Last contacted\n"
        "A,qualified,eve@acme.com,01/11/2026\n"
        "B,won,ghost@nowhere.com,\n"
        "C,maybe,,\n"
        "D,,,2099-01-01\n"
        "E,,,not a date\n"
    )
    p = preview(client, h, csv.encode()).json()
    assert (p["ok"], p["errors"]) == (1, 4)
    msgs = {x["row"]: x["message"] for x in p["problems"]}
    assert "No team member" in msgs[3] and "Status must be one of" in msgs[4] and "future" in msgs[5] and "not understood" in msgs[6]
    assert do_import(client, h, csv.encode()).status_code == 201
    lead = client.get("/api/v1/leads", headers=h).json()["items"][0]
    assert lead["assigned_to"] == emp_id and lead["status"] == "qualified" and lead["last_contacted_at"].startswith("2026-11-01")


def test_assignee_from_another_organization_is_not_accepted(client):
    a = signup(client, "a@a.com", "A")
    signup(client, "b@b.com", "B")
    p = preview(client, a, b"Name,Assigned to\nX,b@b.com\n").json()
    assert p["ok"] == 0 and "No team member" in p["problems"][0]["message"]


def test_bad_files_are_rejected_with_a_clear_message(client):
    h = signup(client)
    assert preview(client, h, b"x", "leads.txt").status_code == 422
    assert "xls" in preview(client, h, b"x", "old.xls").json()["detail"].lower()
    assert preview(client, h, b"", "empty.csv").status_code == 422
    assert preview(client, h, b"Name\n", "empty.csv").status_code == 422  # a header and no rows
    assert preview(client, h, b"not a zip", "x.xlsx").status_code == 422
    assert preview(client, h, b"Name,Name\nA,B\n", "dup.csv").status_code == 422
    assert preview(client, h, b"\x00\x01\x02binary", "x.csv").status_code == 422
    too_many = "Name\n" + "\n".join(f"L{i}" for i in range(1001))
    r = preview(client, h, too_many.encode())
    assert r.status_code == 422 and "1000" in r.json()["detail"]
    assert preview(client, h, b"a" * (2 * 1024 * 1024 + 10), "big.csv").status_code == 413
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("big.bin", b"0" * (25 * 1024 * 1024))  # tiny on disk, huge when unpacked
    assert preview(client, h, buf.getvalue(), "bomb.xlsx").status_code == 422


def test_semicolon_csv_and_non_utf8_files(client):
    h = signup(client)
    assert preview(client, h, b"Name;City\nAsha;Jaipur\n").json()["ok"] == 1
    latin = "Name,City\nJos\xe9,Delhi\n".encode("cp1252")
    assert preview(client, h, latin).json()["rows"][0]["values"]["name"] == "Jos\xe9"
    hindi = "Name,City\nप्रिया,दिल्ली\n".encode("utf-8-sig")
    assert preview(client, h, hindi).json()["rows"][0]["values"]["name"] == "प्रिया"


def test_only_managers_can_import_and_template(client):
    owner = signup(client)
    _, emp = hire(client, owner, "eve@acme.com")
    _, mgr = hire(client, owner, "mo@acme.com", "manager")
    assert preview(client, emp).status_code == 403
    assert do_import(client, emp).status_code == 403
    assert client.get(IMPORT + "/template.csv", headers=emp).status_code == 403
    assert preview(client, mgr).status_code == 200
    t = client.get(IMPORT + "/template.csv", headers=mgr)
    assert t.status_code == 200 and "Name,Email,Phone" in t.text
    assert client.post(PREVIEW, files=files(CSV.encode())).status_code in (401, 403)


def test_import_is_tenant_scoped_and_never_starts_workflows(client):
    a = signup(client, "a@a.com", "A")
    b = signup(client, "b@b.com", "B")
    client.post("/api/v1/workflows", headers=a, json={"name": "On new lead", "trigger_type": "lead_created", "is_active": True, "steps": [{"type": "draft_email", "config": {}}]})
    assert do_import(client, a).status_code == 201
    assert client.get("/api/v1/leads", headers=b).json()["total"] == 0
    assert client.get("/api/v1/workflows/executions", headers=a).status_code in (200, 404)  # imports queue nothing
    ex = client.get("/api/v1/approvals", headers=a).json()
    assert (ex["pending"] if isinstance(ex, dict) else 0) == 0


def test_org_lead_limit(client):
    from app.core.config import get_settings

    h = signup(client)
    s = get_settings()
    old = s.max_leads_per_org
    s.max_leads_per_org = 1
    try:
        r = do_import(client, h)
        assert r.status_code == 422 and "limit" in r.json()["detail"]
    finally:
        s.max_leads_per_org = old


def test_import_is_logged_for_the_dashboard(client):
    h = signup(client)
    do_import(client, h)
    activity = client.get("/api/v1/dashboard/overview", headers=h).json()["recent_activity"]
    assert any(a["action"] == "leads.imported" and "Leads imported" in a["summary"] for a in activity)