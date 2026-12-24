"""Company branding (logo + colour) and invite links."""

import io
from datetime import datetime, timedelta, timezone

from PIL import Image
from sqlalchemy import select

from app.db.models import Invitation
from tests.conftest import login, signup

ORG = "/api/v1/account/organization"
INV = "/api/v1/team/invites"


def png(size=(600, 300), color=(200, 30, 30), fmt="PNG") -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format=fmt)
    return buf.getvalue()


def upload(client, h, data, name="logo.png", ctype="image/png"):
    return client.put(f"{ORG}/logo", headers=h, files={"file": (name, data, ctype)})


def member(client, owner, role, email):
    client.post(
        "/api/v1/team",
        headers=owner,
        json={"email": email, "full_name": "Eve", "password": "supersecret1", "role": role},
    )
    return login(client, email, "supersecret1")


def token_of(link: str) -> str:
    return link.rsplit("/invite/", 1)[1]


# ---------- brand colour ----------
def test_owner_sets_and_clears_brand_colour(client):
    h = signup(client)
    r = client.patch(ORG, headers=h, json={"brand_color": "#7C3AED"})
    assert r.status_code == 200 and r.json()["organization"]["brand_color"] == "#7c3aed"
    assert client.get("/api/v1/auth/me", headers=h).json()["organization"]["brand_color"] == "#7c3aed"
    r = client.patch(ORG, headers=h, json={"brand_color": ""})
    assert r.json()["organization"]["brand_color"] is None


def test_bad_colours_and_unknown_fields_are_rejected(client):
    h = signup(client)
    for bad in ["red", "#12345", "#GGGGGG", "javascript:alert(1)", "#7c3aed;x"]:
        assert client.patch(ORG, headers=h, json={"brand_color": bad}).status_code == 422
    assert client.patch(ORG, headers=h, json={"id": "x"}).status_code == 422


def test_rename_still_works_and_is_admin_only(client):
    owner = signup(client)
    assert client.patch(ORG, headers=owner, json={"name": "Acme Corp"}).json()["organization"]["name"] == "Acme Corp"
    emp = member(client, owner, "employee", "e@acme.com")
    assert client.patch(ORG, headers=emp, json={"name": "Hacked"}).status_code == 403
    assert client.patch(ORG, headers=emp, json={"brand_color": "#000000"}).status_code == 403


# ---------- logo ----------
def test_upload_is_reencoded_to_a_small_png(client):
    h = signup(client)
    r = upload(client, h, png((1200, 600), fmt="JPEG"), "x.jpg", "image/jpeg")
    assert r.status_code == 200
    assert r.json()["organization"]["logo_version"] is not None
    got = client.get(f"{ORG}/logo", headers=h)
    assert got.status_code == 200 and got.headers["content-type"] == "image/png"
    assert got.headers["x-content-type-options"] == "nosniff"
    img = Image.open(io.BytesIO(got.content))
    assert img.format == "PNG" and max(img.size) <= 256 and img.size == (256, 128)  # shape kept


def test_webp_and_png_are_accepted(client):
    h = signup(client)
    assert upload(client, h, png(fmt="WEBP"), "x.webp", "image/webp").status_code == 200
    assert upload(client, h, png(), "x.png").status_code == 200


def test_svg_html_and_garbage_are_refused(client):
    h = signup(client)
    svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    for name, data in [("a.svg", svg), ("a.html", b"<script>x</script>"), ("a.png", b"not an image"), ("a.png", b"")]:
        r = upload(client, h, data, name)
        assert r.status_code == 400, name
    assert client.get(f"{ORG}/logo", headers=h).status_code == 404  # nothing was stored


def test_a_real_image_with_a_lying_extension_is_judged_by_content(client):
    h = signup(client)
    gif = io.BytesIO()
    Image.new("RGB", (10, 10)).save(gif, format="GIF")
    assert upload(client, h, gif.getvalue(), "logo.png", "image/png").status_code == 400  # GIF not allowed


def test_oversize_upload_is_refused(client):
    h = signup(client)
    assert upload(client, h, b"\x89PNG" + b"0" * (1024 * 1024 + 10)).status_code == 400


def test_logo_removal_and_permissions(client):
    owner = signup(client)
    emp = member(client, owner, "employee", "e@acme.com")
    assert upload(client, emp, png()).status_code == 403
    assert upload(client, owner, png()).status_code == 200
    assert client.get(f"{ORG}/logo", headers=emp).status_code == 200  # everyone in the company sees it
    assert client.delete(f"{ORG}/logo", headers=emp).status_code == 403
    r = client.delete(f"{ORG}/logo", headers=owner)
    assert r.status_code == 200 and r.json()["organization"]["logo_version"] is None
    assert client.get(f"{ORG}/logo", headers=owner).status_code == 404


def test_logo_needs_login_and_is_per_company(client):
    a = signup(client, "a@a.com", "A Co")
    b = signup(client, "b@b.com", "B Co")
    assert client.get(f"{ORG}/logo").status_code == 401
    upload(client, a, png(color=(255, 0, 0)))
    assert client.get(f"{ORG}/logo", headers=b).status_code == 404  # B can't see A's logo
    assert client.get(f"{ORG}/logo", headers=a).status_code == 200


# ---------- invites ----------
def create(client, h, email="new@acme.com", role="employee"):
    return client.post(INV, headers=h, json={"email": email, "role": role})


def test_invite_flow_end_to_end(client):
    owner = signup(client)
    r = create(client, owner, role="manager")
    assert r.status_code == 201
    link = r.json()["link"]
    assert "/invite/" in link
    token = token_of(link)

    info = client.get(f"/api/v1/invites/{token}")  # no login needed
    assert info.status_code == 200
    assert info.json() == {"organization_name": "Acme", "email": "new@acme.com", "role": "manager", "role_label": "Manager", "existing_account": False}

    acc = client.post(
        f"/api/v1/invites/{token}/accept", json={"full_name": "Nina New", "password": "supersecret1"}
    )
    assert acc.status_code == 201
    h = {"Authorization": f"Bearer {acc.json()['access_token']}"}
    me = client.get("/api/v1/auth/me", headers=h).json()
    assert me["role"] == "manager" and me["organization"]["name"] == "Acme" and me["email"] == "new@acme.com"
    assert client.post("/api/v1/auth/login", json={"email": "new@acme.com", "password": "supersecret1"}).status_code == 200

    assert client.get(INV, headers=owner).json() == []  # no longer pending
    again = client.post(f"/api/v1/invites/{token}/accept", json={"full_name": "X", "password": "supersecret1"})
    assert again.status_code == 404  # a link works once
    assert client.get(f"/api/v1/invites/{token}").status_code == 404


def test_the_secret_is_not_stored_and_not_listed(client):
    owner = signup(client)
    token = token_of(create(client, owner).json()["link"])
    listing = client.get(INV, headers=owner).json()
    assert len(listing) == 1 and "link" not in listing[0] and token not in str(listing)


def test_only_admins_invite_and_only_the_owner_invites_admins(client):
    owner = signup(client)
    mgr = member(client, owner, "manager", "m@acme.com")
    adm = member(client, owner, "admin", "ad@acme.com")
    assert create(client, mgr).status_code == 403
    assert client.get(INV, headers=mgr).status_code == 403
    assert create(client, adm, "x@acme.com", "admin").status_code == 403  # admin can't mint admins
    assert create(client, adm, "y@acme.com", "employee").status_code == 201
    assert create(client, owner, "z@acme.com", "admin").status_code == 201


def test_owner_role_can_never_be_invited(client):
    owner = signup(client)
    assert client.post(INV, headers=owner, json={"email": "o@acme.com", "role": "owner"}).status_code == 422
    assert client.post(INV, headers=owner, json={"email": "o@acme.com", "role": "superuser"}).status_code == 422


def test_members_cannot_be_invited_but_accounts_elsewhere_can(client):
    owner = signup(client)
    signup(client, "other@x.com", "Other")
    assert create(client, owner, "other@x.com").status_code == 201  # they join with their own password
    assert create(client, owner, "owner@acme.com").status_code == 409


def test_new_invite_cancels_the_old_link(client):
    owner = signup(client)
    old = token_of(create(client, owner).json()["link"])
    new = token_of(create(client, owner).json()["link"])
    assert old != new
    assert client.get(f"/api/v1/invites/{old}").status_code == 404
    assert client.get(f"/api/v1/invites/{new}").status_code == 200
    assert len(client.get(INV, headers=owner).json()) == 1


def test_revoke(client):
    owner = signup(client)
    made = create(client, owner).json()
    assert client.delete(f"{INV}/{made['id']}", headers=owner).status_code == 204
    assert client.get(f"/api/v1/invites/{token_of(made['link'])}").status_code == 404
    assert client.get(INV, headers=owner).json() == []
    assert client.delete(f"{INV}/00000000-0000-0000-0000-000000000000", headers=owner).status_code == 404


def test_expired_link_is_dead(client):
    owner = signup(client)
    token = token_of(create(client, owner).json()["link"])
    from app.db.session import get_db

    db = next(client.app.dependency_overrides[get_db]())
    inv = db.scalar(select(Invitation))
    inv.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()
    assert client.get(f"/api/v1/invites/{token}").status_code == 404
    assert client.post(f"/api/v1/invites/{token}/accept", json={"full_name": "X", "password": "supersecret1"}).status_code == 404
    assert client.get(INV, headers=owner).json() == []


def test_only_a_hash_is_stored(client):
    owner = signup(client)
    token = token_of(create(client, owner).json()["link"])
    from app.db.session import get_db

    db = next(client.app.dependency_overrides[get_db]())
    inv = db.scalar(select(Invitation))
    assert inv.token_hash != token and len(inv.token_hash) == 64


def test_wrong_tokens_get_the_same_404(client):
    for t in ["nope", "a" * 43, "../../etc/passwd"]:
        assert client.get(f"/api/v1/invites/{t}").status_code == 404


def test_other_company_cannot_see_or_revoke_my_invites(client):
    a = signup(client, "a@a.com", "A Co")
    b = signup(client, "b@b.com", "B Co")
    made = create(client, a).json()
    assert client.get(INV, headers=b).json() == []
    assert client.delete(f"{INV}/{made['id']}", headers=b).status_code == 404
    assert client.get(f"/api/v1/invites/{token_of(made['link'])}").status_code == 200  # still valid for A


def test_accept_validates_the_password(client):
    owner = signup(client)
    token = token_of(create(client, owner).json()["link"])
    assert client.post(f"/api/v1/invites/{token}/accept", json={"full_name": "X", "password": "short"}).status_code == 422
    assert client.get(f"/api/v1/invites/{token}").status_code == 200  # a failed attempt doesn't burn the link


def test_account_created_after_invite_blocks_accept(client):
    owner = signup(client)
    token = token_of(create(client, owner, "late@acme.com").json()["link"])
    signup(client, "late@acme.com", "Late Co")  # same address signs up on their own first
    r = client.post(f"/api/v1/invites/{token}/accept", json={"full_name": "X", "password": "supersecret1"})
    assert r.status_code == 409


def test_invite_actions_are_logged(client):
    owner = signup(client)
    made = create(client, owner).json()
    client.delete(f"{INV}/{made['id']}", headers=owner)
    acts = [a["action"] for a in client.get("/api/v1/activity", headers=owner).json()["items"]]
    assert "invite.created" in acts and "invite.revoked" in acts