"""Sign out everywhere, and email verification."""

from urllib.parse import parse_qs, urlparse

import pytest

from app.core.security import create_access_token, create_email_verify_token, decode_access_claims
from app.services import verification
from app.services.email_provider import MockEmailProvider, SendReceipt

API = "/api/v1"


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def signup(client, email="asha@example.com"):
    r = client.post(f"{API}/auth/signup", json={"organization_name": "Acme", "full_name": "Asha", "email": email, "password": "supersecret1"})
    assert r.status_code == 201, r.text
    return r.json()["access_token"]


def me(client, token):
    return client.get(f"{API}/auth/me", headers=bearer(token))


def login(client, email="asha@example.com", password="supersecret1"):
    return client.post(f"{API}/auth/login", json={"email": email, "password": password}).json()["access_token"]


def test_sign_out_others_ends_other_sessions_and_keeps_this_one(client):
    first = signup(client)
    second = login(client)
    r = client.post(f"{API}/auth/sign-out-others", headers=bearer(second))
    assert r.status_code == 200
    assert me(client, first).status_code == 401
    assert me(client, second).status_code == 401  # replaced by the new token
    assert me(client, r.json()["access_token"]).status_code == 200
    assert me(client, login(client)).status_code == 200  # a fresh sign-in works as usual


def test_changing_the_password_signs_other_devices_out(client):
    here, there = signup(client), login(client)
    r = client.post(f"{API}/account/password", headers=bearer(here), json={"current_password": "supersecret1", "new_password": "anotherpass1"})
    assert r.status_code == 200
    assert me(client, there).status_code == 401
    assert me(client, r.json()["access_token"]).status_code == 200


def test_resetting_the_password_signs_everyone_out_and_proves_the_address(client):
    token = signup(client)
    link = client.post(f"{API}/auth/forgot-password", json={"email": "asha@example.com"}).json()["dev_reset_link"]
    reset = parse_qs(urlparse(link).query)["token"][0]
    assert client.post(f"{API}/auth/reset-password", json={"token": reset, "new_password": "anotherpass1"}).status_code == 200
    assert me(client, token).status_code == 401
    assert me(client, login(client, password="anotherpass1")).json()["email_verified"] is True


def test_a_token_without_the_right_version_is_refused(client):
    token = signup(client)
    user, org, version = decode_access_claims(token)
    assert version == 0
    assert me(client, create_access_token(user, org, version + 1)).status_code == 401


def test_verifying_an_email(client):
    token = signup(client)
    assert me(client, token).json()["email_verified"] is False
    r = client.post(f"{API}/auth/resend-verification", headers=bearer(token))
    link = r.json()["dev_verify_link"]
    code = parse_qs(urlparse(link).query)["token"][0]
    for _ in range(2):  # opening it twice is fine
        assert client.post(f"{API}/auth/verify-email", json={"token": code}).status_code == 200
    assert me(client, token).json()["email_verified"] is True


def test_bad_verification_links_are_refused(client):
    token = signup(client)
    user = decode_access_claims(token)[0]
    for bad in ("nonsense", token, create_email_verify_token(user, "someone-else@example.com")):
        assert client.post(f"{API}/auth/verify-email", json={"token": bad}).status_code == 400
    # and a confirmation link is not a sign-in
    assert me(client, create_email_verify_token(user, "asha@example.com")).status_code == 401
    assert me(client, token).json()["email_verified"] is False


class FakeRealProvider:
    name, simulated = "smtp", False

    def __init__(self):
        self.sent = []

    def send(self, **message):
        self.sent.append(message)
        return SendReceipt("smtp", "1", simulated=False)


@pytest.fixture
def real_email(monkeypatch):
    provider = FakeRealProvider()
    monkeypatch.setattr(verification, "get_email_provider", lambda: provider)
    monkeypatch.setattr("app.services.approvals.get_email_provider", lambda: provider)
    return provider


def test_real_sending_never_reveals_the_link_in_the_response(client, real_email):
    token = signup(client)
    r = client.post(f"{API}/auth/resend-verification", headers=bearer(token))
    assert r.status_code == 200 and r.json()["dev_verify_link"] is None
    assert real_email.sent[-1]["to"] == "asha@example.com"
    assert "/verify-email?token=" in real_email.sent[-1]["body"]


def test_real_email_needs_a_confirmed_approver(client, monkeypatch):
    from app.services import approvals as approvals_service
    from tests.test_emails import APPROVALS, ask, make_draft, use_llm

    class Real(MockEmailProvider):
        simulated = False

        def send(self, **kw):
            raise AssertionError("must not send")

    monkeypatch.setattr(approvals_service, "get_email_provider", lambda: Real())
    h = bearer(signup(client))
    use_llm()
    draft, _ = make_draft(client, h)
    request = ask(client, h, draft).json()
    res = client.post(f"{APPROVALS}/{request['id']}/approve", headers=h)
    assert res.status_code == 403 and "Confirm your own email" in res.text
