"""Custom roles and the permission engine."""

import uuid

from app.api.deps import AuthContext
from app.core.permissions import ALL, DEFAULTS, SENSITIVE
from tests.conftest import login, signup

ROLES = "/api/v1/roles"
TEAM = "/api/v1/team"


def add(client, owner, email, role="employee", custom=None):
    body = {"email": email, "full_name": "Pat", "password": "supersecret1", "role": role}
    if custom:
        body["custom_role_id"] = custom
    r = client.post(TEAM, headers=owner, json=body)
    assert r.status_code == 201, r.text
    return login(client, email, "supersecret1"), r.json()["id"]


def mk(client, h, name, perms, expect=201, **extra):
    r = client.post(ROLES, headers=h, json={"name": name, "permissions": perms, **extra})
    assert r.status_code == expect, r.text
    return r.json()


def me(client, h):
    return client.get("/api/v1/auth/me", headers=h).json()


def assign(client, h, pid, role_id):
    return client.patch(f"{TEAM}/{pid}", headers=h, json={"custom_role_id": role_id})


# ---------- built-in roles keep their meaning ----------
def test_me_reports_permissions_and_label_for_each_builtin_role(client):
    owner = signup(client)
    emp, _ = add(client, owner, "e@acme.com", "employee")
    mgr, _ = add(client, owner, "m@acme.com", "manager")
    adm, _ = add(client, owner, "a@acme.com", "admin")
    assert set(me(client, owner)["permissions"]) == ALL and me(client, owner)["role_label"] == "Owner"
    assert set(me(client, adm)["permissions"]) == ALL
    assert set(me(client, mgr)["permissions"]) == DEFAULTS["manager"] and me(client, mgr)["role_label"] == "Manager"
    assert me(client, emp)["permissions"] == [] and me(client, emp)["role_label"] == "Employee"


def test_manager_defaults_match_the_old_rank_rules(client):
    owner = signup(client)
    emp, _ = add(client, owner, "e@acme.com", "employee")
    mgr, _ = add(client, owner, "m@acme.com", "manager")
    assert client.get("/api/v1/lead-forms", headers=emp).status_code == 403
    assert client.get("/api/v1/lead-forms", headers=mgr).status_code == 200
    assert client.get("/api/v1/team/invites", headers=mgr).status_code == 403  # admin-level
    assert client.get(ROLES, headers=mgr).status_code == 403


# ---------- custom roles ----------
def test_custom_role_grants_exactly_what_it_lists(client):
    owner = signup(client)
    emp, pid = add(client, owner, "e@acme.com")
    role = mk(client, owner, "Form Builder", ["forms.manage"])
    assert client.get("/api/v1/lead-forms", headers=emp).status_code == 403  # before
    assert assign(client, owner, pid, role["id"]).status_code == 200
    assert client.get("/api/v1/lead-forms", headers=emp).status_code == 200  # after, no new login needed
    assert client.get("/api/v1/leads/import/template.csv", headers=emp).status_code == 403  # not listed
    m = me(client, emp)
    assert m["permissions"] == ["forms.manage"] and m["role_label"] == "Form Builder" and m["role"] == "employee"


def test_changing_a_role_takes_effect_immediately_and_removing_it_revokes(client):
    owner = signup(client)
    emp, pid = add(client, owner, "e@acme.com")
    role = mk(client, owner, "Importer", ["leads.import"])
    assign(client, owner, pid, role["id"])
    assert client.get("/api/v1/leads/import/template.csv", headers=emp).status_code == 200
    r = client.patch(f"{ROLES}/{role['id']}", headers=owner, json={"permissions": []})
    assert r.status_code == 200 and r.json()["permissions"] == []
    assert client.get("/api/v1/leads/import/template.csv", headers=emp).status_code == 403
    assert client.patch(f"{TEAM}/{pid}", headers=owner, json={"role": "manager"}).status_code == 200
    assert client.get("/api/v1/leads/import/template.csv", headers=emp).status_code == 200  # manager now
    assert me(client, emp)["role_label"] == "Manager"


def test_overview_lists_roles_counts_and_catalog(client):
    owner = signup(client)
    _, pid = add(client, owner, "e@acme.com")
    role = mk(client, owner, "Support", ["leads.import"])
    assign(client, owner, pid, role["id"])
    o = client.get(ROLES, headers=owner).json()
    assert [b["key"] for b in o["builtin"]] == ["owner", "admin", "manager", "employee"]
    assert next(b for b in o["builtin"] if b["key"] == "employee")["members"] == 0  # moved to the custom role
    assert next(b for b in o["builtin"] if b["key"] == "owner")["members"] == 1
    assert o["custom"][0]["name"] == "Support" and o["custom"][0]["members"] == 1
    assert {p["key"] for p in o["catalog"]} == ALL and o["you_can_grant_sensitive"] is True
    team = client.get(TEAM, headers=owner).json()
    row = next(t for t in team if t["email"] == "e@acme.com")
    assert row["role_label"] == "Support" and row["custom_role_id"] == role["id"]


def test_overview_needs_a_people_or_roles_permission(client):
    owner = signup(client)
    emp, _ = add(client, owner, "e@acme.com")
    assert client.get(ROLES, headers=emp).status_code == 403
    assert client.get(ROLES).status_code == 401


# ---------- validation ----------
def test_validation(client):
    owner = signup(client)
    mk(client, owner, "Good", ["leads.import"])
    assert mk(client, owner, "x", [], expect=422)  # too short
    mk(client, owner, "Bad perms", ["leads.import", "nuke.everything"], expect=422)
    mk(client, owner, "good", ["leads.import"], expect=409)  # same name, any case
    for taken in ["Manager", "admin", "OWNER", "employee"]:
        mk(client, owner, taken, [], expect=409)
    assert client.post(ROLES, headers=owner, json={"name": "Extra", "permissions": [], "id": "x"}).status_code == 422
    assert client.post(ROLES, headers=owner, json={"name": "Dupes", "permissions": ["leads.import", "leads.import"]}).status_code == 201


def test_company_role_limit(client):
    owner = signup(client)
    for i in range(20):
        mk(client, owner, f"Role {i:02d}", [])
    mk(client, owner, "One too many", [], expect=409)


# ---------- escalation guards ----------
def test_only_people_with_roles_manage_can_make_roles(client):
    owner = signup(client)
    mgr, _ = add(client, owner, "m@acme.com", "manager")
    mk(client, mgr, "Nope", [], expect=403)


def test_admin_cannot_hand_out_the_powerful_permissions(client):
    owner = signup(client)
    adm, _ = add(client, owner, "a@acme.com", "admin")
    for key in SENSITIVE:
        mk(client, adm, f"Role {key}", [key], expect=403)
    mk(client, adm, "Plain", ["leads.delete"], expect=201)  # ordinary permissions are fine
    mk(client, owner, "Powerful", ["team.manage"], expect=201)  # the owner can


def test_you_cannot_give_what_you_do_not_hold(client):
    owner = signup(client)
    helper_role = mk(client, owner, "Role Maker", ["roles.manage", "goals.manage"])
    helper, pid = add(client, owner, "h@acme.com", custom=helper_role["id"])
    mk(client, helper, "Escalate", ["goals.manage", "leads.delete"], expect=403)  # lacks leads.delete
    mk(client, helper, "Fine", ["goals.manage"], expect=201)


def test_cannot_edit_a_role_stronger_than_yours(client):
    owner = signup(client)
    strong = mk(client, owner, "Strong", ["leads.delete", "leads.import"])
    maker = mk(client, owner, "Maker", ["roles.manage", "leads.import"])
    helper, _ = add(client, owner, "h@acme.com", custom=maker["id"])
    assert client.patch(f"{ROLES}/{strong['id']}", headers=helper, json={"name": "Renamed"}).status_code == 403
    assert client.delete(f"{ROLES}/{strong['id']}", headers=helper).status_code == 403
    # a role holding powerful permissions can only be changed by the owner, even by the person who has it
    own = client.patch(f"{ROLES}/{maker['id']}", headers=helper, json={"description": "mine"})
    assert own.status_code == 403
    mine = mk(client, helper, "Small", ["leads.import"])
    assert client.patch(f"{ROLES}/{mine['id']}", headers=helper, json={"description": "ok"}).status_code == 200


def test_people_manager_cannot_assign_a_role_with_powers_they_lack(client):
    owner = signup(client)
    people = mk(client, owner, "People", ["team.manage"])
    importer = mk(client, owner, "Importer", ["leads.import"])
    pm, _ = add(client, owner, "pm@acme.com", custom=people["id"])
    _, target = add(client, owner, "t@acme.com")
    assert assign(client, pm, target, importer["id"]).status_code == 403
    # a built-in role is bounded the same way: a manager can do things this person can't
    assert client.patch(f"{TEAM}/{target}", headers=pm, json={"role": "manager"}).status_code == 403
    assert client.patch(f"{TEAM}/{target}", headers=pm, json={"role": "employee"}).status_code == 200


def test_people_manager_cannot_touch_someone_stronger_or_an_admin(client):
    owner = signup(client)
    people = mk(client, owner, "People", ["team.manage"])
    pm, _ = add(client, owner, "pm@acme.com", custom=people["id"])
    _, mgr_id = add(client, owner, "m@acme.com", "manager")
    _, adm_id = add(client, owner, "a@acme.com", "admin")
    assert client.patch(f"{TEAM}/{mgr_id}", headers=pm, json={"role": "employee"}).status_code == 403  # manager holds more
    assert client.delete(f"{TEAM}/{mgr_id}", headers=pm).status_code == 403
    assert client.patch(f"{TEAM}/{adm_id}", headers=pm, json={"role": "employee"}).status_code == 403
    assert client.post(f"{TEAM}/{adm_id}/reset-2fa", headers=pm).status_code == 403


def test_nobody_can_make_a_manager_an_admin_through_custom_roles(client):
    owner = signup(client)
    adm, _ = add(client, owner, "a@acme.com", "admin")
    _, pid = add(client, owner, "e@acme.com")
    assert client.patch(f"{TEAM}/{pid}", headers=adm, json={"role": "admin"}).status_code == 403


def test_assignment_body_needs_exactly_one_of_role_or_custom_role(client):
    owner = signup(client)
    _, pid = add(client, owner, "e@acme.com")
    role = mk(client, owner, "Role R", [])
    assert client.patch(f"{TEAM}/{pid}", headers=owner, json={}).status_code == 422
    both = {"role": "manager", "custom_role_id": role["id"]}
    assert client.patch(f"{TEAM}/{pid}", headers=owner, json=both).status_code == 422
    assert client.patch(f"{TEAM}/{pid}", headers=owner, json={"role": "owner"}).status_code == 422


def test_assigning_a_role_from_another_company_is_a_404(client):
    a = signup(client, "a@a.com", "A Co")
    b = signup(client, "b@b.com", "B Co")
    theirs = mk(client, b, "Theirs", ["leads.delete"])
    _, pid = add(client, a, "e@a.com")
    assert assign(client, a, pid, theirs["id"]).status_code == 404
    assert client.patch(f"{ROLES}/{theirs['id']}", headers=a, json={"name": "Mine now"}).status_code == 404
    assert client.delete(f"{ROLES}/{theirs['id']}", headers=a).status_code == 404
    assert client.get(ROLES, headers=a).json()["custom"] == []
    assert client.post(TEAM, headers=a, json={"email": "x@a.com", "full_name": "X", "password": "supersecret1", "custom_role_id": theirs["id"]}).status_code == 404


# ---------- deleting ----------
def test_cannot_delete_a_role_people_are_using(client):
    owner = signup(client)
    _, pid = add(client, owner, "e@acme.com")
    role = mk(client, owner, "InUse", [])
    assign(client, owner, pid, role["id"])
    r = client.delete(f"{ROLES}/{role['id']}", headers=owner)
    assert r.status_code == 409 and "1 person" in r.json()["detail"]
    client.patch(f"{TEAM}/{pid}", headers=owner, json={"role": "employee"})
    assert client.delete(f"{ROLES}/{role['id']}", headers=owner).status_code == 204
    assert client.get(ROLES, headers=owner).json()["custom"] == []


def test_role_changes_are_logged(client):
    owner = signup(client)
    role = mk(client, owner, "Logged", [])
    client.patch(f"{ROLES}/{role['id']}", headers=owner, json={"permissions": ["leads.import"]})
    client.delete(f"{ROLES}/{role['id']}", headers=owner)
    acts = [a["action"] for a in client.get("/api/v1/activity", headers=owner).json()["items"]]
    assert {"role.created", "role.updated", "role.deleted"} <= set(acts)


# ---------- invites with a custom role ----------
def test_invite_with_a_custom_role(client):
    owner = signup(client)
    role = mk(client, owner, "Importer", ["leads.import"])
    r = client.post("/api/v1/team/invites", headers=owner, json={"email": "n@acme.com", "custom_role_id": role["id"]})
    assert r.status_code == 201 and r.json()["role_label"] == "Importer"
    token = r.json()["link"].rsplit("/invite/", 1)[1]
    assert client.get(f"/api/v1/invites/{token}").json()["role_label"] == "Importer"
    acc = client.post(f"/api/v1/invites/{token}/accept", json={"full_name": "Nina", "password": "supersecret1"})
    h = {"Authorization": f"Bearer {acc.json()['access_token']}"}
    m = me(client, h)
    assert m["role_label"] == "Importer" and m["permissions"] == ["leads.import"]


def test_invite_cannot_carry_a_role_the_inviter_may_not_grant(client):
    owner = signup(client)
    adm, _ = add(client, owner, "a@acme.com", "admin")
    sensitive = mk(client, owner, "People", ["team.manage"])
    r = client.post("/api/v1/team/invites", headers=adm, json={"email": "n@acme.com", "custom_role_id": sensitive["id"]})
    assert r.status_code == 403


# ---------- notifications follow permissions, not role names ----------
def test_approval_notifications_go_to_whoever_can_decide(client):
    from app.db.models import OrganizationMember
    from app.db.session import get_db
    from app.services.notify import members_with_permission
    from sqlalchemy import select

    owner = signup(client)
    role = mk(client, owner, "Approver", ["approvals.decide"])
    _, approver = add(client, owner, "ap@acme.com", custom=role["id"])
    _, plain = add(client, owner, "pl@acme.com")
    _, mgr = add(client, owner, "m@acme.com", "manager")
    db = next(client.app.dependency_overrides[get_db]())
    org = db.scalar(select(OrganizationMember.organization_id))
    got = {str(x) for x in members_with_permission(db, org, "approvals.decide")}
    assert approver in got and mgr in got and plain not in got


def test_ctx_can_is_fail_closed():
    ctx = AuthContext(user=None, organization_id=uuid.uuid4(), role="employee")
    assert not ctx.can("leads.delete") and not ctx.can("made.up")
    owner = AuthContext(user=None, organization_id=uuid.uuid4(), role="owner")
    assert owner.can("leads.delete")