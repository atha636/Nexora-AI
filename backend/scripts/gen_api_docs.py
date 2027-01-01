"""Rebuilds docs/api.md from the running app's OpenAPI schema, so the list of endpoints can never go stale.

    python -m scripts.gen_api_docs
"""
from pathlib import Path

from app.main import app

HEAD = """# Nexora AI - API reference

Base path: `/api/v1`. Interactive docs (Swagger UI) are served at `/docs` and the OpenAPI schema at `/openapi.json` when the backend runs; they are the source of truth for request and response bodies. This list is generated: run `python -m scripts.gen_api_docs` from `backend/` after adding routes.

## Conventions

- **Auth**: `Authorization: Bearer <token>` from `POST /auth/login`. Only `/health`, `/public/*` and the sign-up, login, password-reset, email-confirmation and invitation-accept calls need no token.
- **Tenancy**: the organization is taken from the signed-in user's membership; never send an organization id. Another tenant's record returns `404`.
- **Roles and permissions**: built-in roles rank `employee < manager < admin < owner`; companies can also define custom roles made of named permissions. Insufficient access returns `403`.
- **Platform console** (`/platform/*`): only for platform operators (promoted from the command line, two-factor required). Everyone else gets `404`. Support sessions are read-only and time-limited.
- **Plans**: free, pro and enterprise limits (members, leads, documents). Going over a limit returns `402`. A suspended company gets `403` everywhere except `GET /auth/me`.
- **Errors**: JSON `{"detail": ...}`; `401` unauthenticated, `402` plan limit, `403` forbidden, `404` not found, `422` validation, `429` rate limited, `503` AI not configured.
- **Streaming**: `POST /agent/chat/stream` answers with server-sent events (`start`, `tool_start`, `tool_end`, `token`, `reset`, then `done` or `error`). Closing the connection stops the run.
- **Approvals**: endpoints that would send email or change data on the AI's behalf create an approval request first; nothing executes until it is approved.

## Endpoints
"""


def main() -> None:
    schema = app.openapi()
    groups: dict[str, list[tuple[str, str, str]]] = {}
    for path, ops in schema["paths"].items():
        for method, op in ops.items():
            if method.lower() not in {"get", "post", "put", "patch", "delete"}:
                continue
            tag = (op.get("tags") or ["other"])[0]
            summary = (op.get("summary") or "").strip()
            groups.setdefault(tag, []).append((method.upper(), path.removeprefix("/api/v1"), summary))
    out = [HEAD]
    total = 0
    for tag in sorted(groups):
        out.append(f"\n### {tag.replace('-', ' ').replace('_', ' ').title()}\n\n| Method | Path |\n|---|---|")
        for method, path, _ in groups[tag]:
            out.append(f"| {method} | `{path}` |")
            total += 1
    out.append(f"\n_{total} endpoints._\n")
    Path(__file__).resolve().parents[2].joinpath("docs", "api.md").write_text("\n".join(out), encoding="utf-8")
    print(f"wrote {total} endpoints")


if __name__ == "__main__":
    main()