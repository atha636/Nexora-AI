import logging
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.db.tenancy import ReadOnlySession
from app.api.v1 import account, agent, custom_fields, ai_quality, data_quality, lead_import, meetings, pinned_charts, quotes, two_factor, lead_forms, public_forms, lead_notes, lead_contact, email_templates, goals, scoring, approvals, auth, dashboard, documents, emails, health, insights, invites, platform, roles, teams, leads, notifications, observability, sales, tasks, reports, team, views, workflows
from app.core.config import get_settings
from app.core.logging_safety import install_redaction
from app.core.ratelimit import identity, limiter
from app.db.session import get_session_factory
from app.services.sweeper import sweep_stuck_runs

settings = get_settings()
install_redaction()
log = logging.getLogger("nexora")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """On startup, fail runs that were interrupted by a restart or a sleeping free-tier instance."""
    try:
        factory = _app.dependency_overrides.get(get_session_factory, get_session_factory)()
        with factory() as db:
            sweep_stuck_runs(db)
    except Exception:  # noqa: BLE001 - never block startup (e.g. database not migrated yet)
        log.warning("Startup sweep skipped", exc_info=False)
    yield


app = FastAPI(
    lifespan=lifespan,
    title=f"{settings.app_name} API",
    version=settings.app_version,
    description="Your Intelligent AI Agent for Business Operations.",
)


DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")
API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Adds a request id to every response and the standard browser protections."""
    request_id = uuid.uuid4().hex[:16]
    request.state.request_id = request_id
    response = await call_next(request)
    h = response.headers
    h["X-Request-ID"] = request_id
    h["X-Content-Type-Options"] = "nosniff"
    h["X-Frame-Options"] = "DENY"
    h["Referrer-Policy"] = "no-referrer"
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if not request.url.path.startswith(DOCS_PATHS):  # the docs page needs scripts, so no strict CSP there
        h["Content-Security-Policy"] = API_CSP
    if request.url.path.startswith("/api"):
        h["Cache-Control"] = "no-store"
    if settings.environment == "production":
        h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.exception_handler(ReadOnlySession)
async def read_only_refused(request: Request, exc: ReadOnlySession):
    """A support view tried to change something (for example a page that writes while it loads). Refused."""
    return JSONResponse({"detail": "A support view is read-only"}, status_code=403)


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    """Anything unexpected becomes a generic 500. Details go to the (redacted) log, never to the client."""
    request_id = getattr(request.state, "request_id", None)
    log.error("Unhandled error on %s %s (request %s): %s", request.method, request.url.path, request_id, type(exc).__name__)
    return JSONResponse({"detail": "Something went wrong on our side.", "request_id": request_id}, status_code=500)


@app.middleware("http")
async def reject_oversized_uploads(request: Request, call_next):
    """Cheap early rejection using the Content-Length header, before the body is read.
    (The upload endpoint also enforces the real limit on the bytes it receives.)"""
    if request.url.path.endswith("/documents/upload"):
        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > settings.max_upload_bytes + 1024 * 1024:
            return JSONResponse({"detail": "The file is too large."}, status_code=413)
    return await call_next(request)


WRITE_METHODS = ("POST", "PUT", "PATCH", "DELETE")


@app.middleware("http")
async def write_ceiling(request: Request, call_next):
    """A generous ceiling on how fast one person can change data, on top of the stricter limits on sensitive
    endpoints. It stops a stolen token or a runaway script from hammering the database."""
    current = get_settings()  # read per request, like the other limiters, so a changed setting takes effect at once
    if current.rate_limit_enabled and request.method in WRITE_METHODS and request.url.path.startswith("/api/v1"):
        retry = limiter.hit(f"write:{identity(request)}", current.write_limit_per_minute, 60)
        if retry:
            return JSONResponse(
                {"detail": f"Too many changes in a short time. Please wait {retry} seconds and try again."},
                status_code=429,
                headers={"Retry-After": str(retry)},
            )
    return await call_next(request)


# Added AFTER the middleware above so CORS is the outermost layer: even the 413 reply above
# then carries CORS headers and the browser can show the real error message.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


for r in (
    health.router,
    auth.router,
    roles.router,
    invites.team_router,  # before team.router so /team/invites is never read as a member id
    team.router,
    teams.router,
    custom_fields.router,
    teams.rules_router,
    invites.public_router,
    platform.router,
    account.router,
    lead_import.router,  # before leads.router: /leads/import/... must not be read as a lead id
    lead_notes.router,  # /leads/{id}/notes
    leads.router,
    sales.router,
    quotes.router,
    documents.router,
    agent.router,
    dashboard.dashboard_router,
    dashboard.analytics_router,
    insights.router,
    emails.router,
    approvals.router,
    workflows.router,
    ai_quality.router,
    observability.router,
    notifications.router,
    tasks.router,
    meetings.router,
    pinned_charts.router,
    data_quality.router,
    reports.router,
    views.router,
    scoring.router,
    goals.router,
    email_templates.router,
    lead_contact.router,
    lead_forms.router,
    two_factor.router,
    public_forms.router,
):
    app.include_router(r, prefix="/api/v1")