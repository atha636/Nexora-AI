"""Round T: teams, auto-assignment rules, and who may see which lead."""

import time
import uuid

from sqlalchemy import select

from app.agent.tools import SearchLeadsArgs, ToolContext, search_leads
from app.api.deps import context_for
from app.db.models import Lead, OrganizationMember, Profile
from app.services import public_forms as pf
from tests.conftest import login, signup

API = "/api/v1"
TEAMS = f"{API}/teams"
RULES = f"{API}/assignment-rules"
LEADS = f"{API}/leads"
ROLES = f"{API}/roles"


def add(client, owner, email, role="employee", custom=None):
    body = {"email": email, "full_name": email.split("@")[0].title(), "password": "supersecret1", "role": role}
    if custom:
        body["custom_role_id"] = custom
    r = client.post(f"{API}/team", headers=owner, json=body)
    assert r.status_code == 201, r.text
    return login(client, email, "supersecret1"), r.json()["id"]


def team(client, h, name, members=(), expect=201):
    r = client.post(TEAMS, headers=h, json={"name": name, "member_ids": list(members)})
    assert r.status_code == expect, r.text
    return r.json()


def rule(client, h, name, team_id, expect=201, **kw):
    r = client.post(RULES, headers=h, json={"name": name, "team_id": team_id, **kw})
    assert r.status_code == expect, r.text
    return r.json()


def lead(client, h, name="Lead", expect=201, **kw):
    r = client.post(LEADS, headers=h, json={"name": name, **kw})
    assert r.status_code == expect, r.text
    return r.json()


def scope(client, h, value, expect=200):
    r = client.put(f"{ROLES}/employee-scope", headers=h, json={"scope": value})
    assert r.status_code == expect, r.text


def names(client, h, **params):
    r = client.get(LEADS, headers=h, params={"page_size": 100, **params})
    assert r.status_code == 200, r.text
    return sorted(i["name"] for i in r.json()["items"])


def me(client, h):
    return client.get(f"{API}/auth/me", headers=h).json()


# ------------------------------------------------------------------ teams
def test_team_crud_and_members(client):
    owner = signup(client)
    _, a = add(client, owner, "a@acme.com")
    _, b = add(client, owner, "b@acme.com")
    t = team(client, owner, "Delhi sales", [a])
    assert [m["id"] for m in t["members"]] == [a] and t["lead_count"] == 0
    assert team(client, owner, "delhi SALES", expect=409)  # names are unique, ignoring case
    r = client.put(f"{TEAMS}/{t['id']}/members", headers=owner, json={"member_ids": [a, b, a]})
    assert r.status_code == 200 and len(r.json()["members"]) == 2  # duplicates ignored
    assert client.patch(f"{TEAMS}/{t['id']}", headers=owner, json={"name": "Delhi team"}).json()["name"] == "Delhi team"
    assert len(client.get(TEAMS, headers=owner).json()) == 1
    assert client.delete(f"{TEAMS}/{t['id']}", headers=owner).status_code == 204
    assert client.get(TEAMS, headers=owner).json() == []


def test_only_company_members_can_join_a_team(client):
    owner = signup(client)
    other = signup(client, "boss@rival.com", "Rival")
    _, outsider = add(client, other, "x@rival.com")
    team(client, owner, "Sales", [outsider], expect=422)
    t = team(client, owner, "Sales")
    assert client.put(f"{TEAMS}/{t['id']}/members", headers=owner, json={"member_ids": [outsider]}).status_code == 422
    assert client.put(f"{TEAMS}/{uuid.uuid4()}/members", headers=owner, json={"member_ids": []}).status_code == 404


def test_teams_are_private_to_each_company(client):
    a = signup(client)
    b = signup(client, "b@other.com", "Other")
    t = team(client, a, "Secret")
    assert client.get(TEAMS, headers=b).json() == []
    assert client.patch(f"{TEAMS}/{t['id']}", headers=b, json={"name": "Hacked"}).status_code == 404
    assert client.delete(f"{TEAMS}/{t['id']}", headers=b).status_code == 404
    assert client.put(f"{TEAMS}/{t['id']}/members", headers=b, json={"member_ids": []}).status_code == 404


def test_employees_can_see_teams_but_not_change_them(client):
    owner = signup(client)
    emp, _ = add(client, owner, "e@acme.com")
    mgr, _ = add(client, owner, "m@acme.com", "manager")
    t = team(client, owner, "Sales")
    assert client.get(TEAMS, headers=emp).status_code == 200
    assert client.post(TEAMS, headers=emp, json={"name": "Mine"}).status_code == 403
    assert client.delete(f"{TEAMS}/{t['id']}", headers=emp).status_code == 403
    assert client.get(RULES, headers=emp).status_code == 403
    assert team(client, mgr, "Managed")  # managers hold teams.manage by default


def test_deleting_a_team_keeps_leads_and_removes_its_rules(client):
    owner = signup(client)
    t = team(client, owner, "Delhi")
    rule(client, owner, "Delhi leads", t["id"], city="Delhi")
    l = lead(client, owner, "Asha", city="Delhi")
    assert l["team_id"] == t["id"]
    assert client.delete(f"{TEAMS}/{t['id']}", headers=owner).status_code == 204
    assert client.get(f"{LEADS}/{l['id']}", headers=owner).json()["team_id"] is None
    assert client.get(RULES, headers=owner).json() == []


def test_removing_a_person_takes_them_off_their_teams(client):
    owner = signup(client)
    _, a = add(client, owner, "a@acme.com")
    t = team(client, owner, "Sales", [a])
    assert client.delete(f"{API}/team/{a}", headers=owner).status_code == 204
    assert client.get(TEAMS, headers=owner).json()[0]["members"] == []
    assert t["id"]


# ------------------------------------------------------------------ rules
def test_first_matching_rule_wins_and_order_can_change(client):
    owner = signup(client)
    north = team(client, owner, "North")
    delhi = team(client, owner, "Delhi")
    r1 = rule(client, owner, "North high", north["id"], priority="high")
    r2 = rule(client, owner, "Delhi", delhi["id"], city="delhi")
    assert [r["position"] for r in (r1, r2)] == [0, 1]
    assert lead(client, owner, "A", city="Delhi", priority="high")["team_id"] == north["id"]  # first rule wins
    assert lead(client, owner, "B", city="DELHI", priority="low")["team_id"] == delhi["id"]  # ignoring case
    assert lead(client, owner, "C", city="Pune", priority="low")["team_id"] is None  # nothing matches
    order = client.post(f"{RULES}/reorder", headers=owner, json={"ids": [r2["id"], r1["id"]]})
    assert [r["name"] for r in order.json()] == ["Delhi", "North high"]
    assert lead(client, owner, "D", city="Delhi", priority="high")["team_id"] == delhi["id"]
    assert client.post(f"{RULES}/reorder", headers=owner, json={"ids": [r1["id"]]}).status_code == 422  # must list every rule


def test_paused_rules_and_source_matching(client):
    owner = signup(client)
    t = team(client, owner, "Web")
    r = rule(client, owner, "Web leads", t["id"], source="web form")
    assert lead(client, owner, "A", source="Web form: Pricing")["team_id"] == t["id"]  # contains, ignoring case
    assert lead(client, owner, "B", source="Referral")["team_id"] is None
    assert client.patch(f"{RULES}/{r['id']}", headers=owner, json={"is_active": False}).json()["is_active"] is False
    assert lead(client, owner, "C", source="Web form")["team_id"] is None


def test_rules_never_override_a_person_s_choice(client):
    owner = signup(client)
    _, a = add(client, owner, "a@acme.com")
    t = team(client, owner, "Delhi", [a])
    rule(client, owner, "Delhi", t["id"], city="Delhi", mode="balanced")
    mine = lead(client, owner, "Chosen", city="Delhi", assigned_to=me(client, owner)["id"])
    assert mine["team_id"] is None and mine["assigned_to"] == me(client, owner)["id"]  # left alone
    other = team(client, owner, "Other")
    picked = lead(client, owner, "Picked", city="Delhi", team_id=other["id"])
    assert picked["team_id"] == other["id"] and picked["assigned_to"] is None


def test_balanced_rule_hands_leads_to_the_least_busy_member(client):
    owner = signup(client)
    _, a = add(client, owner, "a@acme.com")
    _, b = add(client, owner, "b@acme.com")
    t = team(client, owner, "Delhi", [a, b])
    rule(client, owner, "Delhi", t["id"], city="Delhi", mode="balanced")
    lead(client, owner, "Existing", assigned_to=a)  # a already has one open lead
    got = [lead(client, owner, f"L{i}", city="Delhi")["assigned_to"] for i in range(4)]
    assert got[0] == b  # b is less busy
    assert sorted(got.count(x) for x in (a, b)) == [2, 2]  # then they take turns


def test_team_only_rule_leaves_the_owner_empty(client):
    owner = signup(client)
    _, a = add(client, owner, "a@acme.com")
    t = team(client, owner, "Delhi", [a])
    rule(client, owner, "Delhi", t["id"], city="Delhi", mode="team")
    l = lead(client, owner, "A", city="Delhi")
    assert l["team_id"] == t["id"] and l["assigned_to"] is None


def test_rule_validation(client):
    owner = signup(client)
    other = signup(client, "o@other.com", "Other")
    foreign = team(client, other, "Foreign")
    t = team(client, owner, "Mine")
    rule(client, owner, "x", t["id"], expect=422)  # name too short
    rule(client, owner, "Bad team", foreign["id"], expect=404)  # another company's team
    rule(client, owner, "Bad priority", t["id"], expect=422, priority="urgent")
    rule(client, owner, "Bad mode", t["id"], expect=422, mode="random")
    r = rule(client, owner, "Good", t["id"], city="  ")  # blank is "any city"
    assert r["city"] is None
    assert client.patch(f"{RULES}/{r['id']}", headers=owner, json={"team_id": None}).status_code == 422
    assert client.patch(f"{RULES}/{r['id']}", headers=other, json={"name": "Hacked"}).status_code == 404
    assert client.delete(f"{RULES}/{r['id']}", headers=other).status_code == 404
    assert client.delete(f"{RULES}/{r['id']}", headers=owner).status_code == 204


def test_apply_rules_to_existing_leads_dry_run_first(client):
    owner = signup(client)
    for name, city in (("A", "Delhi"), ("B", "Delhi"), ("C", "Pune")):
        lead(client, owner, name, city=city)  # no rules yet
    t = team(client, owner, "Delhi")
    rule(client, owner, "Delhi", t["id"], city="Delhi")
    dry = client.post(f"{RULES}/apply", headers=owner, json={}).json()
    assert dry["dry_run"] is True and (dry["checked"], dry["matched"], dry["unmatched"]) == (3, 2, 1)
    assert client.get(TEAMS, headers=owner).json()[0]["lead_count"] == 0  # a dry run changes nothing
    done = client.post(f"{RULES}/apply", headers=owner, json={"dry_run": False}).json()
    assert done["matched"] == 2 and done["by_rule"][0]["count"] == 2
    assert client.get(TEAMS, headers=owner).json()[0]["lead_count"] == 2
    again = client.post(f"{RULES}/apply", headers=owner, json={"dry_run": False}).json()
    assert again["matched"] == 0 and again["checked"] == 1  # only Pune is still unfiled


def test_public_form_and_import_use_the_rules(client):
    owner = signup(client)
    t = team(client, owner, "Web")
    rule(client, owner, "Web", t["id"], source="Web form")
    form = client.post(f"{API}/lead-forms", headers=owner, json={"name": "Contact", "title": "Hi"}).json()
    slug = form["slug"]
    r = client.post(f"{API}/public/forms/{slug}/submit", json={"name": "Asha", "email": "asha@x.com", "token": pf.make_token(slug, now=time.time() - 10)})
    assert r.status_code in (200, 201, 202), r.text
    with client.session_factory() as db:
        assert db.scalar(select(Lead.team_id).where(Lead.name == "Asha")) == uuid.UUID(t["id"])
    csv = "Name,Email,Source\nBen,ben@x.com,Web form: import\nCal,cal@x.com,Referral\n"
    r = client.post(f"{LEADS}/import", headers=owner, files={"file": ("l.csv", csv.encode(), "text/csv")})
    assert r.status_code in (200, 201), r.text
    with client.session_factory() as db:
        assert db.scalar(select(Lead.team_id).where(Lead.name == "Ben")) == uuid.UUID(t["id"])
        assert db.scalar(select(Lead.team_id).where(Lead.name == "Cal")) is None


# ------------------------------------------------------------------ who sees which lead
def setup_company(client):
    """Owner, two employees (Asha, Ben) on different teams, one manager, and four leads."""
    owner = signup(client)
    asha, a = add(client, owner, "asha@acme.com")
    ben, b = add(client, owner, "ben@acme.com")
    mgr, _ = add(client, owner, "mgr@acme.com", "manager")
    delhi = team(client, owner, "Delhi", [a])
    pune = team(client, owner, "Pune", [b])
    l1 = lead(client, owner, "Asha's own", assigned_to=a, city="Delhi")
    l2 = lead(client, owner, "Delhi team lead", team_id=delhi["id"], city="Delhi")
    l3 = lead(client, owner, "Ben's own", assigned_to=b, city="Pune")
    l4 = lead(client, owner, "Nobody's", city="Goa")
    return dict(owner=owner, asha=asha, ben=ben, mgr=mgr, a=a, b=b, delhi=delhi, pune=pune, l1=l1, l2=l2, l3=l3, l4=l4)


def test_default_is_everyone_sees_everything(client):
    c = setup_company(client)
    assert me(client, c["asha"])["lead_scope"] == "all"
    assert len(names(client, c["asha"])) == 4


def test_own_scope_shows_only_my_leads_everywhere(client):
    c = setup_company(client)
    scope(client, c["owner"], "own")
    asha = c["asha"]
    assert me(client, asha)["lead_scope"] == "own"
    assert names(client, asha) == ["Asha's own"]
    assert client.get(f"{LEADS}/cities", headers=asha).json() == ["Delhi"]
    assert client.get(f"{LEADS}/{c['l1']['id']}", headers=asha).status_code == 200
    for other in ("l2", "l3", "l4"):
        lid = c[other]["id"]
        assert client.get(f"{LEADS}/{lid}", headers=asha).status_code == 404  # looks like a missing lead
        assert client.patch(f"{LEADS}/{lid}", headers=asha, json={"status": "won"}).status_code == 404
        assert client.get(f"{LEADS}/{lid}/activity", headers=asha).status_code == 404
        assert client.get(f"{LEADS}/{lid}/notes", headers=asha).status_code == 404
        assert client.post(f"{LEADS}/{lid}/contact", headers=asha, json={"channel": "call"}).status_code == 404
        assert client.get(f"{API}/scoring/leads/{lid}", headers=asha).status_code == 404
        assert client.post(f"{API}/tasks", headers=asha, json={"title": "Call", "lead_id": lid}).status_code == 404
        assert client.get(f"{API}/tasks", headers=asha, params={"lead_id": lid}).status_code == 404
    ids = [c[k]["id"] for k in ("l1", "l2", "l3", "l4")]
    scores = client.post(f"{API}/scoring/lookup", headers=asha, json={"ids": ids}).json()
    assert list(scores) == [c["l1"]["id"]]  # hidden ids are simply left out
    # a person with a limited view can never reach other people's leads through a bulk action
    r = client.post(f"{LEADS}/bulk-update", headers=asha, json={"ids": ids, "priority": "high"})
    assert r.json() == {"updated": 1}
    assert client.get(f"{LEADS}/{c['l3']['id']}", headers=c["owner"]).json()["priority"] == "medium"


def test_team_scope_shows_my_leads_plus_my_teams_leads(client):
    c = setup_company(client)
    scope(client, c["owner"], "team")
    assert names(client, c["asha"]) == ["Asha's own", "Delhi team lead"]
    assert names(client, c["ben"]) == ["Ben's own"]  # Pune has no team-filed leads
    assert client.get(f"{LEADS}/{c['l2']['id']}", headers=c["ben"]).status_code == 404
    assert names(client, c["asha"], team_id=c["delhi"]["id"]) == ["Delhi team lead"]
    # moving someone onto a team immediately widens what they see
    client.put(f"{TEAMS}/{c['delhi']['id']}/members", headers=c["owner"], json={"member_ids": [c["a"], c["b"]]})
    assert names(client, c["ben"]) == ["Ben's own", "Delhi team lead"]


def test_managers_admins_and_owner_always_see_everything(client):
    c = setup_company(client)
    scope(client, c["owner"], "own")
    adm, _ = add(client, c["owner"], "adm@acme.com", "admin")
    for h in (c["owner"], c["mgr"], adm):
        assert len(names(client, h)) == 4
        assert me(client, h)["lead_scope"] == "all"


def test_new_leads_stay_visible_to_the_person_who_made_them(client):
    c = setup_company(client)
    scope(client, c["owner"], "own")
    made = lead(client, c["asha"], "Fresh one")
    assert made["assigned_to"] == c["a"]
    assert "Fresh one" in names(client, c["asha"])
    # even when a rule files it under a team the creator is not on
    t = team(client, c["owner"], "Goa", [])
    rule(client, c["owner"], "Goa", t["id"], city="Goa", mode="team")
    goa = lead(client, c["asha"], "Goa lead", city="Goa")
    assert goa["team_id"] == t["id"] and goa["assigned_to"] == c["a"]


def test_export_hot_leads_and_activity_feed_respect_the_view(client):
    c = setup_company(client)
    custom = client.post(ROLES, headers=c["owner"], json={"name": "Reporter", "permissions": ["reports.export", "observability.view"], "lead_scope": "own"}).json()
    rep, _ = add(client, c["owner"], "rep@acme.com", custom=custom["id"])
    csv = client.get(f"{API}/reports/leads.csv", headers=rep)
    assert csv.status_code == 200, csv.text
    assert "Asha" not in csv.text and "Ben's own" not in csv.text  # reporter has no leads of their own
    hot = client.get(f"{API}/scoring/hot-leads", headers=rep).json()
    assert hot == []
    feed = client.get(f"{API}/dashboard/overview", headers=rep).json()["recent_activity"]
    assert not any("Asha's own" in i["summary"] or "Ben's own" in i["summary"] for i in feed)
    log = client.get(f"{API}/activity", headers=rep, params={"limit": 100}).json()["items"]
    assert not any((i["details"] or {}).get("name") in ("Asha's own", "Ben's own", "Nobody's") for i in log)
    owner_feed = client.get(f"{API}/dashboard/overview", headers=c["owner"]).json()["recent_activity"]
    assert any("Asha's own" in i["summary"] for i in owner_feed)


def test_ai_agent_search_respects_the_view(client):
    c = setup_company(client)
    scope(client, c["owner"], "own")
    with client.session_factory() as db:
        user = db.scalar(select(Profile).where(Profile.email == "asha@acme.com"))
        member = db.scalar(select(OrganizationMember).where(OrganizationMember.profile_id == user.id))
        auth = context_for(db, user, member)
        found = search_leads(ToolContext(db, auth, None), SearchLeadsArgs()).data
    assert found["total_matching"] == 1 and found["leads"][0]["name"] == "Asha's own"


def test_leads_in_other_companies_stay_invisible(client):
    c = setup_company(client)
    other = signup(client, "o@other.com", "Other")
    assert names(client, other) == []
    assert client.get(f"{LEADS}/{c['l1']['id']}", headers=other).status_code == 404
    assert client.get(TEAMS, headers=other).json() == []


# ------------------------------------------------------------------ custom roles carry a view
def test_custom_role_has_its_own_view(client):
    c = setup_company(client)
    role = client.post(ROLES, headers=c["owner"], json={"name": "Delhi rep", "permissions": [], "lead_scope": "team"})
    assert role.status_code == 201 and role.json()["lead_scope"] == "team"
    rep, rid = add(client, c["owner"], "rep@acme.com", custom=role.json()["id"])
    assert me(client, rep)["lead_scope"] == "team"
    client.put(f"{TEAMS}/{c['delhi']['id']}/members", headers=c["owner"], json={"member_ids": [rid]})
    assert names(client, rep) == ["Delhi team lead"]
    upd = client.patch(f"{ROLES}/{role.json()['id']}", headers=c["owner"], json={"lead_scope": "all"})
    assert upd.json()["lead_scope"] == "all" and len(names(client, rep)) == 4  # takes effect straight away
    assert client.post(ROLES, headers=c["owner"], json={"name": "Bad", "permissions": [], "lead_scope": "everything"}).status_code == 422


def test_roles_overview_reports_the_employee_view(client):
    owner = signup(client)
    assert client.get(ROLES, headers=owner).json()["employee_lead_scope"] == "all"
    scope(client, owner, "team")
    ov = client.get(ROLES, headers=owner).json()
    assert ov["employee_lead_scope"] == "team" and ov["your_lead_scope"] == "all"
    scope(client, owner, "everyone", expect=422)


def test_only_people_who_manage_roles_can_change_the_view(client):
    owner = signup(client)
    emp, _ = add(client, owner, "e@acme.com")
    mgr, _ = add(client, owner, "m@acme.com", "manager")
    scope(client, emp, "own", expect=403)
    scope(client, mgr, "own", expect=403)  # managers don't hold roles.manage


# ------------------------------------------------------------------ nobody can widen their own view
def power_role(client, owner, view):
    """A role that can manage people, roles and teams, but only sees `view` leads."""
    perms = ["leads.delete", "leads.import", "teams.manage", "forms.manage", "reports.export", "goals.manage", "documents.manage",
             "workflows.run", "approvals.decide", "team.view_work", "observability.view", "team.manage", "roles.manage"]
    return client.post(ROLES, headers=owner, json={"name": f"Lead {view}", "permissions": perms, "lead_scope": view}).json()


def test_someone_limited_to_their_team_cannot_widen_anyone_s_view(client):
    c = setup_company(client)
    role = power_role(client, c["owner"], "team")
    boss, boss_id = add(client, c["owner"], "boss@acme.com", custom=role["id"])
    # cannot make a role (or the employee role) that sees more than they do
    assert client.post(ROLES, headers=boss, json={"name": "Wide", "permissions": [], "lead_scope": "all"}).status_code == 403
    assert client.post(ROLES, headers=boss, json={"name": "Narrow", "permissions": [], "lead_scope": "own"}).status_code == 201
    scope(client, boss, "all", expect=403)
    scope(client, boss, "own")
    # cannot hand out the built-in manager role (sees all) or invite one
    assert client.patch(f"{API}/team/{c['b']}", headers=boss, json={"role": "manager"}).status_code == 403
    inv = client.post(f"{API}/team/invites", headers=boss, json={"email": "new@acme.com", "role": "manager"})
    assert inv.status_code == 403
    # and cannot manage teams, which would let them add themselves anywhere
    assert client.post(TEAMS, headers=boss, json={"name": "Everything"}).status_code == 403
    assert client.put(f"{TEAMS}/{c['pune']['id']}/members", headers=boss, json={"member_ids": [boss_id]}).status_code == 403
    assert client.get(RULES, headers=boss).status_code == 403
    # cannot edit a role that sees more than they do
    wide = client.post(ROLES, headers=c["owner"], json={"name": "Wide view", "permissions": [], "lead_scope": "all"}).json()
    assert client.patch(f"{ROLES}/{wide['id']}", headers=boss, json={"name": "Renamed"}).status_code == 403
    assert client.delete(f"{ROLES}/{wide['id']}", headers=boss).status_code == 403


def test_someone_with_full_view_can_manage_teams_through_a_custom_role(client):
    c = setup_company(client)
    role = power_role(client, c["owner"], "all")
    boss, _ = add(client, c["owner"], "boss@acme.com", custom=role["id"])
    assert team(client, boss, "Allowed")
    assert client.get(RULES, headers=boss).status_code == 200


def test_cannot_change_a_member_who_sees_more(client):
    c = setup_company(client)
    role = power_role(client, c["owner"], "team")
    boss, _ = add(client, c["owner"], "boss@acme.com", custom=role["id"])
    mgr_id = next(m["id"] for m in client.get(f"{API}/team", headers=c["owner"]).json() if m["email"] == "mgr@acme.com")
    r = client.patch(f"{API}/team/{mgr_id}", headers=boss, json={"role": "employee"})
    assert r.status_code == 403  # the manager sees all leads, the boss does not


def test_balanced_rule_shares_an_import_evenly(client):
    owner = signup(client)
    _, a = add(client, owner, "a@acme.com")
    _, b = add(client, owner, "b@acme.com")
    t = team(client, owner, "Delhi", [a, b])
    rule(client, owner, "Delhi", t["id"], city="Delhi", mode="balanced")
    csv = "Name,City\n" + "".join(f"Lead {i},Delhi\n" for i in range(6))
    r = client.post(f"{LEADS}/import", headers=owner, files={"file": ("l.csv", csv.encode(), "text/csv")})
    assert r.status_code in (200, 201), r.text
    with client.session_factory() as db:
        owners = list(db.scalars(select(Lead.assigned_to).where(Lead.city == "Delhi")))
    assert sorted(owners.count(uuid.UUID(x)) for x in (a, b)) == [3, 3]