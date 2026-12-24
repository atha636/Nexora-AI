import uuid

from app.core.security import create_access_token, decode_access_claims
from app.db.models import Organization, OrganizationMember, Profile
from tests.conftest import login, signup

PASSWORD = "supersecret1"


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def me(client, h):
    return client.get("/api/v1/auth/me", headers=h).json()


def invite(client, h, email, role="employee"):
    r = client.post("/api/v1/team/invites", headers=h, json={"email": email, "role": role})
    assert r.status_code == 201, r.text
    return r.json()["link"].rsplit("/", 1)[1]


def two_companies(client):
    """Bea owns "Beta" and has joined "Acme" as an employee."""
    acme = signup(client, "owner@acme.com", "Acme")
    beta = signup(client, "bea@beta.com", "Beta")
    token = invite(client, acme, "bea@beta.com")
    r = client.post(f"/api/v1/invites/{token}/join", json={"password": PASSWORD})
    assert r.status_code == 200, r.text
    return acme, beta, bearer(r.json()["access_token"])


def companies(client, h):
    return {c["name"]: c for c in client.get("/api/v1/auth/companies", headers=h).json()}


def lead_names(client, h):
    return [x["name"] for x in client.get("/api/v1/leads", headers=h).json()["items"]]


def test_an_existing_account_joins_a_second_company_with_its_password(client):
    acme, beta, bea_in_acme = two_companies(client)
    got = me(client, bea_in_acme)
    assert got["organization"]["name"] == "Acme" and got["role"] == "employee" and got["email"] == "bea@beta.com"
    assert me(client, beta)["organization"]["name"] == "Beta"  # the old sign-in still points at Beta
    mine = companies(client, bea_in_acme)
    assert set(mine) == {"Acme", "Beta"} and mine["Acme"]["current"] and not mine["Beta"]["current"]
    assert mine["Beta"]["role_label"] == "Owner" and mine["Acme"]["role_label"] == "Employee"
    assert companies(client, acme).keys() == {"Acme"}  # the Acme owner learns nothing about Beta


def test_the_invite_link_alone_is_not_enough(client):
    acme = signup(client, "owner@acme.com", "Acme")
    signup(client, "bea@beta.com", "Beta")
    token = invite(client, acme, "bea@beta.com")
    assert client.get(f"/api/v1/invites/{token}").json()["existing_account"] is True
    r = client.post(f"/api/v1/invites/{token}/join", json={"password": "wrong-password"})
    assert r.status_code == 400  # not 401, which the browser reads as "signed out"
    assert client.post(f"/api/v1/invites/{token}/accept", json={"full_name": "Imposter", "password": PASSWORD}).status_code == 409
    assert client.post(f"/api/v1/invites/{token}/join", json={"password": PASSWORD}).status_code == 200
    assert client.post(f"/api/v1/invites/{token}/join", json={"password": PASSWORD}).status_code == 404  # used up


def test_new_addresses_cannot_use_join(client):
    acme = signup(client, "owner@acme.com", "Acme")
    token = invite(client, acme, "new@x.com")
    assert client.get(f"/api/v1/invites/{token}").json()["existing_account"] is False
    assert client.post(f"/api/v1/invites/{token}/join", json={"password": PASSWORD}).status_code == 409


def test_someone_already_in_the_company_cannot_be_invited_again(client):
    acme, _, _ = two_companies(client)
    r = client.post("/api/v1/team/invites", headers=acme, json={"email": "bea@beta.com", "role": "employee"})
    assert r.status_code == 409 and "already in your company" in r.json()["detail"]


def test_two_factor_is_required_to_join(client):
    from tests.test_two_factor import turn_on  # reuse the real setup flow

    acme = signup(client, "owner@acme.com", "Acme")
    beta = signup(client, "bea@beta.com", "Beta")
    _, backup_codes = turn_on(client, beta, "bea@beta.com")
    token = invite(client, acme, "bea@beta.com")
    url = f"/api/v1/invites/{token}/join"
    first = client.post(url, json={"password": PASSWORD}).json()
    assert first["mfa_required"] is True and first["access_token"] is None
    assert client.post(url, json={"password": PASSWORD, "code": "000000"}).status_code == 400
    assert client.post(url, json={"password": PASSWORD, "code": backup_codes[0]}).status_code == 200


def test_switching_changes_which_companys_data_is_seen(client):
    acme, beta, bea = two_companies(client)
    client.post("/api/v1/leads", headers=acme, json={"name": "Acme Lead"})
    client.post("/api/v1/leads", headers=beta, json={"name": "Beta Lead"})
    assert lead_names(client, bea) == ["Acme Lead"]
    r = client.post("/api/v1/auth/switch", headers=bea, json={"organization_id": companies(client, bea)["Beta"]["id"]})
    assert r.status_code == 200, r.text
    in_beta = bearer(r.json()["access_token"])
    assert lead_names(client, in_beta) == ["Beta Lead"]
    assert me(client, in_beta)["role"] == "owner"  # role comes from that company's membership
    assert me(client, bea)["role"] == "employee"
    acts = client.get("/api/v1/activity", headers=in_beta).json()
    assert "auth.company_switched" in [a["action"] for a in (acts["items"] if isinstance(acts, dict) else acts)]


def test_private_things_do_not_follow_you_between_companies(client):
    _, beta, bea = two_companies(client)
    client.post("/api/v1/agent/memory", headers=beta, json={"content": "Beta secret discount is 40%"})
    client.post("/api/v1/tasks", headers=beta, json={"title": "Beta task"})
    assert "Beta secret" not in client.get("/api/v1/agent/context", headers=bea).text
    assert client.get("/api/v1/tasks?state=all", headers=bea).json()["total"] == 0


def test_cannot_switch_into_a_company_you_are_not_in(client):
    acme = signup(client, "owner@acme.com", "Acme")
    other = signup(client, "o@other.com", "Other")
    other_id = me(client, other)["organization"]["id"]
    assert client.post("/api/v1/auth/switch", headers=acme, json={"organization_id": other_id}).status_code == 404
    assert client.post("/api/v1/auth/switch", headers=acme, json={"organization_id": str(uuid.uuid4())}).status_code == 404


def test_a_token_naming_a_foreign_company_is_refused(client):
    acme = signup(client, "owner@acme.com", "Acme")
    other = signup(client, "o@other.com", "Other")
    uid = me(client, acme)["id"]
    forged = bearer(create_access_token(uid, me(client, other)["organization"]["id"]))  # even correctly signed
    assert client.get("/api/v1/auth/me", headers=forged).status_code == 401
    assert client.get("/api/v1/leads", headers=forged).status_code == 401
    assert client.get("/api/v1/leads", headers=bearer(create_access_token(uid, "not-a-uuid"))).status_code == 401


def test_every_sign_in_names_a_company(client):
    h = signup(client, "owner@acme.com", "Acme")
    org = me(client, h)["organization"]["id"]
    for headers in (h, login(client, "owner@acme.com", PASSWORD)):
        assert decode_access_claims(headers["Authorization"].split()[1])[1] == org


def test_being_removed_signs_you_out_of_that_company_instead_of_moving_you(client):
    acme, _, bea = two_companies(client)
    bea_id = me(client, bea)["id"]
    assert client.delete(f"/api/v1/team/{bea_id}", headers=acme).status_code == 204
    assert client.get("/api/v1/auth/me", headers=bea).status_code == 401  # never silently becomes Beta
    again = login(client, "bea@beta.com", PASSWORD)
    assert me(client, again)["organization"]["name"] == "Beta"


def test_a_suspended_company_does_not_trap_you(client):
    _, _, bea = two_companies(client)
    mine = companies(client, bea)
    with client.session_factory() as db:
        db.get(Organization, uuid.UUID(mine["Acme"]["id"])).status = "suspended"
        db.commit()
    assert client.get("/api/v1/leads", headers=bea).status_code == 403
    assert companies(client, bea)["Acme"]["status"] == "suspended"
    r = client.post("/api/v1/auth/switch", headers=bea, json={"organization_id": mine["Beta"]["id"]})
    assert r.status_code == 200
    beta = bearer(r.json()["access_token"])
    assert client.post("/api/v1/auth/switch", headers=beta, json={"organization_id": mine["Acme"]["id"]}).status_code == 403
    assert me(client, login(client, "bea@beta.com", PASSWORD))["organization"]["name"] == "Beta"  # skips the suspended one


def test_one_company_cannot_reset_a_shared_persons_two_factor(client):
    acme, _, bea = two_companies(client)
    bea_id = me(client, bea)["id"]
    r = client.post(f"/api/v1/team/{bea_id}/reset-2fa", headers=acme)
    assert r.status_code == 409 and "another company" in r.json()["detail"]