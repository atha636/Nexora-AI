import pytest

from app.core.config import get_settings
from app.core.ratelimit import limiter
from tests.conftest import signup


@pytest.fixture
def limits_on():
    s = get_settings()
    old = s.write_limit_per_minute
    s.rate_limit_enabled = True
    limiter.reset()
    yield s
    s.write_limit_per_minute = old


def lead(client, h, i):
    return client.post("/api/v1/leads", headers=h, json={"name": f"Lead {i}", "email": f"l{i}@example.com"})


def test_write_ceiling_blocks_a_runaway_writer_but_not_reads(client, limits_on):
    h = signup(client)
    limiter.reset()
    limits_on.write_limit_per_minute = 5
    codes = [lead(client, h, i).status_code for i in range(8)]
    assert codes[:5] == [201] * 5 and codes[5:] == [429] * 3
    res = lead(client, h, 99)
    assert res.status_code == 429 and int(res.headers["Retry-After"]) >= 1 and "Too many changes" in res.json()["detail"]
    assert client.get("/api/v1/leads", headers=h).status_code == 200  # reading is never blocked by the write ceiling


def test_write_ceiling_is_per_person(client, limits_on):
    a = signup(client)
    b = signup(client, email="b@other.com", org="Other")
    limiter.reset()
    limits_on.write_limit_per_minute = 2
    assert [lead(client, a, i).status_code for i in range(3)] == [201, 201, 429]
    assert lead(client, b, 1).status_code == 201  # someone else is unaffected


def test_limited_reply_still_carries_cors_headers(client, limits_on):
    h = signup(client)
    limiter.reset()
    limits_on.write_limit_per_minute = 1
    lead(client, h, 1)
    res = client.post("/api/v1/leads", headers={**h, "Origin": "http://localhost:5173"}, json={"name": "x"})
    assert res.status_code == 429
    assert res.headers.get("access-control-allow-origin") == "http://localhost:5173"  # the browser can show the message


def test_password_change_is_strictly_limited(client, limits_on):
    h = signup(client)
    limiter.reset()
    codes = [
        client.post("/api/v1/account/password", headers=h, json={"current_password": "wrong-password-1", "new_password": "another-secret-22"}).status_code
        for _ in range(7)
    ]
    assert 429 not in codes[:5] and codes[5:] == [429, 429]