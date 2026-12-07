import csv
import io
import time

from app.core.config import get_settings
from app.core.ratelimit import limiter
from app.db.models import ActivityLog, BackupCode, Profile
from app.services import totp
from tests.conftest import login, signup

PW = "supersecret1"


def hire(client, owner, email, role="employee"):
    r = client.post("/api/v1/team", headers=owner, json={"email": email, "full_name": email.split("@")[0].title(), "password": PW, "role": role})
    assert r.status_code == 201, r.text
    return r.json()["id"], login(client, email, PW)


def secret_of(client, email="owner@acme.com"):
    with client.session_factory() as db:
        return totp.decrypt_secret(db.query(Profile).filter_by(email=email).one().totp_secret_enc)


def turn_on(client, h, email="owner@acme.com"):
    s = client.post("/api/v1/auth/2fa/setup", headers=h, json={"password": PW}).json()["secret"]
    r = client.post("/api/v1/auth/2fa/enable", headers=h, json={"code": totp.code_at(s)})
    assert r.status_code == 200, r.text
    return s, r.json()["backup_codes"]


def first_step(client, email, password=PW):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def next_code(secret):
    """A valid code for the NEXT window: the one just used can't be reused, so tests step forward."""
    return totp._code_for(secret, totp.current_step() + 1)


# ---------------------------------------------------------------- the maths
def test_rfc6238_test_vector():
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # "12345678901234567890" in base32
    assert totp._code_for(secret, 59 // 30) == "287082"  # RFC 6238 appendix B (SHA-1), last 6 digits of 94287082
    assert totp.verify_code(secret, "287082", now=59) == 1


def test_window_replay_and_junk():
    s = totp.new_secret()
    now = 1_000_000.0
    c = totp.code_at(s, now)
    assert totp.verify_code(s, c, now=now) == totp.current_step(now)
    assert totp.verify_code(s, c, now=now + 30) is not None  # one step of clock drift is fine
    assert totp.verify_code(s, c, now=now + 120) is None
    assert totp.verify_code(s, c, last_used_step=totp.current_step(now), now=now) is None  # already used
    for junk in ("", "12345", "1234567", "abcdef", "000000" if c != "000000" else "111111"):
        assert totp.verify_code(s, junk, now=now) is None
    assert totp.verify_code(s, c[:3] + " " + c[3:], now=now) is not None  # spaces from copy-paste are fine


def test_secret_encryption_roundtrip_and_tamper():
    enc = totp.encrypt_secret("ABCDEF")
    assert "ABCDEF" not in enc and totp.decrypt_secret(enc) == "ABCDEF"
    assert totp.decrypt_secret(enc[:-4] + "AAAA") is None and totp.decrypt_secret("junk") is None


def test_backup_codes_look_right_and_hash_ignores_format():
    codes = totp.new_backup_codes()
    assert len(set(codes)) == 10 and all(len(c) == 11 and c[5] == "-" for c in codes)
    assert totp.hash_backup(codes[0]) == totp.hash_backup(codes[0].upper().replace("-", " "))
    assert totp.looks_like_backup(codes[0]) and not totp.looks_like_backup("123456")


# ---------------------------------------------------------------- setting up
def test_login_unchanged_without_two_factor(client):
    signup(client)
    r = first_step(client, "owner@acme.com")
    assert r.status_code == 200 and r.json()["access_token"] and r.json()["mfa_required"] is False


def test_setup_needs_password_and_nothing_changes_until_confirmed(client):
    h = signup(client)
    assert client.post("/api/v1/auth/2fa/setup", headers=h, json={"password": "wrongwrong"}).status_code == 403
    r = client.post("/api/v1/auth/2fa/setup", headers=h, json={"password": PW})
    assert r.status_code == 200 and r.json()["otpauth_uri"].startswith("otpauth://totp/") and r.json()["secret"] in r.json()["otpauth_uri"]
    assert client.get("/api/v1/auth/2fa/status", headers=h).json() == {"enabled": False, "backup_codes_left": 0}
    assert first_step(client, "owner@acme.com").json()["mfa_required"] is False  # not enforced yet


def test_enable_needs_a_correct_code_and_returns_backup_codes_once(client):
    h = signup(client)
    assert client.post("/api/v1/auth/2fa/enable", headers=h, json={"code": "123456"}).status_code == 400  # no setup yet
    s = client.post("/api/v1/auth/2fa/setup", headers=h, json={"password": PW}).json()["secret"]
    bad = "000000" if totp.code_at(s) != "000000" else "111111"
    assert client.post("/api/v1/auth/2fa/enable", headers=h, json={"code": bad}).status_code == 400
    r = client.post("/api/v1/auth/2fa/enable", headers=h, json={"code": totp.code_at(s)})
    assert r.status_code == 200 and len(r.json()["backup_codes"]) == 10
    assert client.get("/api/v1/auth/2fa/status", headers=h).json() == {"enabled": True, "backup_codes_left": 10}
    assert client.post("/api/v1/auth/2fa/setup", headers=h, json={"password": PW}).status_code == 409
    with client.session_factory() as db:
        stored = db.query(Profile).one().totp_secret_enc
        assert s not in stored  # never stored in the clear
        assert all(c.replace("-", "") not in h2.code_hash for c in r.json()["backup_codes"] for h2 in db.query(BackupCode))


# ---------------------------------------------------------------- signing in
def test_password_alone_no_longer_gets_in(client):
    h = signup(client)
    turn_on(client, h)
    r = first_step(client, "owner@acme.com")
    assert r.status_code == 200 and r.json()["mfa_required"] is True and r.json()["access_token"] is None
    mfa = r.json()["mfa_token"]
    # The temporary token is useless as a login token anywhere else.
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {mfa}"}).status_code == 401
    assert client.get("/api/v1/leads", headers={"Authorization": f"Bearer {mfa}"}).status_code == 401


def test_full_login_with_app_code_and_replay_is_refused(client):
    h = signup(client)
    s, _ = turn_on(client, h)
    mfa = first_step(client, "owner@acme.com").json()["mfa_token"]
    code = next_code(s)
    ok = client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": code})
    assert ok.status_code == 200
    token = {"Authorization": f"Bearer {ok.json()['access_token']}"}
    assert client.get("/api/v1/auth/me", headers=token).status_code == 200
    again = client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": code})
    assert again.status_code == 401  # the same code can't be used twice


def test_wrong_code_and_bad_tokens(client):
    h = signup(client)
    s, _ = turn_on(client, h)
    mfa = first_step(client, "owner@acme.com").json()["mfa_token"]
    assert client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": "000000"}).status_code == 401
    assert client.post("/api/v1/auth/login/2fa", json={"mfa_token": "garbage", "code": next_code(s)}).status_code == 401
    # a normal access token must not work as the temporary token either
    assert client.post("/api/v1/auth/login/2fa", json={"mfa_token": h["Authorization"].split()[1], "code": next_code(s)}).status_code == 401


def test_backup_code_works_once_and_is_audited(client):
    h = signup(client)
    _, codes = turn_on(client, h)
    mfa = first_step(client, "owner@acme.com").json()["mfa_token"]
    ok = client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": codes[0].upper()})
    assert ok.status_code == 200
    again = client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": codes[0]})
    assert again.status_code == 401
    token = {"Authorization": f"Bearer {ok.json()['access_token']}"}
    assert client.get("/api/v1/auth/2fa/status", headers=token).json()["backup_codes_left"] == 9
    with client.session_factory() as db:
        assert db.query(ActivityLog).filter_by(action="auth.backup_code_used").count() == 1


def test_guessing_is_throttled(client):
    get_settings().rate_limit_enabled = True
    limiter.reset()
    h = signup(client)
    s, _ = turn_on(client, h)
    mfa = first_step(client, "owner@acme.com").json()["mfa_token"]
    codes = [client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": "000000"}).status_code for _ in range(10)]
    # 8 attempts per account in total; turning two-factor on already used one of them
    assert codes[:7] == [401] * 7 and codes[7:] == [429, 429, 429]
    # Even the right code is refused while locked out.
    assert client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": next_code(s)}).status_code == 429


def test_password_reset_does_not_bypass_two_factor(client):
    h = signup(client)
    turn_on(client, h)
    with client.session_factory() as db:
        from app.core.security import create_reset_token
        user = db.query(Profile).one()
        token = create_reset_token(str(user.id), user.password_hash)
    assert client.post("/api/v1/auth/reset-password", json={"token": token, "new_password": "brandnewpass1"}).status_code == 200
    assert first_step(client, "owner@acme.com", "brandnewpass1").json()["mfa_required"] is True


# ---------------------------------------------------------------- turning it off
def test_disable_needs_password_and_code(client):
    h = signup(client)
    s, codes = turn_on(client, h)
    assert client.post("/api/v1/auth/2fa/disable", headers=h, json={"password": "wrongwrong", "code": next_code(s)}).status_code == 403
    assert client.post("/api/v1/auth/2fa/disable", headers=h, json={"password": PW, "code": "000000"}).status_code == 403
    assert client.post("/api/v1/auth/2fa/disable", headers=h, json={"password": PW, "code": codes[1]}).status_code == 200  # a backup code works too
    assert client.get("/api/v1/auth/2fa/status", headers=h).json() == {"enabled": False, "backup_codes_left": 0}
    assert first_step(client, "owner@acme.com").json()["mfa_required"] is False
    with client.session_factory() as db:
        assert db.query(BackupCode).count() == 0 and db.query(Profile).one().totp_secret_enc is None


def test_new_backup_codes_replace_the_old_ones(client):
    h = signup(client)
    s, old = turn_on(client, h)
    r = client.post("/api/v1/auth/2fa/backup-codes", headers=h, json={"password": PW, "code": next_code(s)})
    assert r.status_code == 200 and set(r.json()["backup_codes"]).isdisjoint(old)
    mfa = first_step(client, "owner@acme.com").json()["mfa_token"]
    assert client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": old[0]}).status_code == 401
    assert client.post("/api/v1/auth/login/2fa", json={"mfa_token": mfa, "code": r.json()["backup_codes"][0]}).status_code == 200


def test_two_factor_events_are_in_the_audit_trail(client):
    h = signup(client)
    s, _ = turn_on(client, h)
    client.post("/api/v1/auth/2fa/disable", headers=h, json={"password": PW, "code": next_code(s)})
    with client.session_factory() as db:
        actions = {a.action for a in db.query(ActivityLog)}
    assert {"auth.2fa_enabled", "auth.2fa_disabled"} <= actions


# ---------------------------------------------------------------- admin reset
def test_admin_can_reset_a_teammates_two_factor(client):
    owner = signup(client)
    uid, emp = hire(client, owner, "e@acme.com")
    turn_on(client, emp, "e@acme.com")
    assert first_step(client, "e@acme.com").json()["mfa_required"] is True
    _, mgr = hire(client, owner, "m@acme.com", "manager")
    assert client.post(f"/api/v1/team/{uid}/reset-2fa", headers=mgr).status_code == 403  # managers can't
    assert client.post(f"/api/v1/team/{uid}/reset-2fa", headers=owner).status_code == 204
    assert first_step(client, "e@acme.com").json()["mfa_required"] is False
    with client.session_factory() as db:
        assert db.query(ActivityLog).filter_by(action="member.2fa_reset").count() == 1


def test_reset_follows_the_same_rules_as_role_changes(client):
    owner = signup(client)
    me = client.get("/api/v1/auth/me", headers=owner).json()["id"]
    aid, admin = hire(client, owner, "a@acme.com", "admin")
    bid, other_admin = hire(client, owner, "b@acme.com", "admin")
    assert client.post(f"/api/v1/team/{me}/reset-2fa", headers=admin).status_code == 403  # not the owner
    assert client.post(f"/api/v1/team/{aid}/reset-2fa", headers=admin).status_code == 400  # not yourself
    assert client.post(f"/api/v1/team/{bid}/reset-2fa", headers=admin).status_code == 403  # admins can't touch admins
    stranger = signup(client, email="x@other.com", org="Other")
    other_id = client.get("/api/v1/auth/me", headers=stranger).json()["id"]
    assert client.post(f"/api/v1/team/{other_id}/reset-2fa", headers=owner).status_code == 404  # other org


# ---------------------------------------------------------------- audit export
EXPORT = "/api/v1/activity/export.csv"


def rows(res):
    return list(csv.reader(io.StringIO(res.text.lstrip("﻿"))))


def test_only_admins_can_export(client):
    owner = signup(client)
    _, mgr = hire(client, owner, "m@acme.com", "manager")
    _, adm = hire(client, owner, "a@acme.com", "admin")
    assert client.get(EXPORT).status_code == 401
    assert client.get(EXPORT, headers=mgr).status_code == 403
    assert client.get(EXPORT, headers=adm).status_code == 200


def test_export_has_the_trail_and_records_itself(client):
    h = signup(client)
    client.post("/api/v1/leads", headers=h, json={"name": "Priya"})
    res = rows(client.get(EXPORT, headers=h))
    assert res[0] == ["time_utc", "who", "email", "action", "entity_type", "entity_id", "details"]
    actions = [r[3] for r in res[1:]]
    assert "organization.created" in actions and "lead.created" in actions
    assert any(r[1] == "Olivia Owner" and r[2] == "owner@acme.com" for r in res[1:])
    again = [r[3] for r in rows(client.get(EXPORT, headers=h))[1:]]
    assert "audit.exported" in again  # the first export was logged


def test_export_is_formula_safe(client):
    h = signup(client, name="=HYPERLINK(\"http://evil\")")
    client.post("/api/v1/leads", headers=h, json={"name": "@cmd"})
    res = rows(client.get(EXPORT, headers=h))
    assert all(not c[:1] in ("=", "+", "-", "@") for r in res[1:] for c in r[1:3] + r[6:7])
    assert any(r[1].startswith("'=HYPERLINK") for r in res[1:])


def test_export_never_shows_another_orgs_rows_and_never_secrets(client):
    a, b = signup(client), signup(client, email="o@b.com", org="Other", name="Bob Owner")
    client.post("/api/v1/leads", headers=b, json={"name": "Secret Lead"})
    text = client.get(EXPORT, headers=a).text
    assert "Secret Lead" not in text and "Bob Owner" not in text
    s, _ = turn_on(client, a)
    text = client.get(EXPORT, headers=a).text
    assert s not in text and "totp" not in text.lower() and "password" not in text.lower()


def test_export_filters_and_validation(client):
    h = signup(client)
    client.post("/api/v1/leads", headers=h, json={"name": "Priya"})
    only = rows(client.get(EXPORT, headers=h, params={"action": "lead"}))
    assert {r[3] for r in only[1:]} == {"lead.created"}
    assert client.get(EXPORT, headers=h, params={"since": "2020-01-02", "until": "2020-01-01"}).status_code == 422
    assert client.get(EXPORT, headers=h, params={"since": "2020-01-01", "until": "2022-01-01"}).status_code == 422
    assert len(rows(client.get(EXPORT, headers=h, params={"since": "2020-01-01", "until": "2020-01-02"}))) == 1  # header only
    r = client.get(EXPORT, headers=h)
    assert r.headers["content-type"].startswith("text/csv") and "attachment" in r.headers["content-disposition"] and r.headers["x-export-truncated"] == "false"


def test_export_row_cap(client, monkeypatch):
    monkeypatch.setattr("app.api.v1.observability.MAX_AUDIT_ROWS", 2)
    h = signup(client)
    for n in range(4):
        client.post("/api/v1/leads", headers=h, json={"name": f"L{n}"})
    r = client.get(EXPORT, headers=h)
    assert len(rows(r)) == 3 and r.headers["x-export-truncated"] == "true"