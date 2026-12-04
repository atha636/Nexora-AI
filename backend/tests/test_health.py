def test_health_ok(client):
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"
    assert body["service"] == "Nexora AI"


def test_cors_allows_frontend_origin(client):
    res = client.options(
        "/api/v1/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert res.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_cors_preflight_allows_every_method_the_api_uses(client):
    """A browser asks permission (OPTIONS) before PUT/PATCH/DELETE. Tests that call the API directly never do,
    so a method missing from the CORS list passes every other test and still breaks in the browser."""
    from app.main import app

    methods = {m.upper() for path in app.openapi()["paths"].values() for m in path} - {"HEAD", "OPTIONS"}
    assert {"GET", "POST", "PUT", "PATCH", "DELETE"} <= methods
    for method in sorted(methods):
        res = client.options(
            "/api/v1/leads",
            headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": method, "Access-Control-Request-Headers": "authorization,content-type"},
        )
        assert res.status_code == 200, f"{method} preflight failed: {res.status_code}"