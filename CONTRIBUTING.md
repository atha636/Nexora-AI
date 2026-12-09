# Contributing to Nexora AI

Thanks for helping. This guide covers setup, the checks every change must pass, and the security rules that are not negotiable in a multi-tenant app.

## Setup

```powershell
# Backend
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy ..\.env.example .env        # then edit it
alembic upgrade head
uvicorn app.main:app --reload

# Frontend (second terminal)
cd frontend
npm install
npm run dev
```

The backend defaults to SQLite, so no database is needed to start. Postgres-only features (Row Level Security, pgvector) need a Postgres `DATABASE_URL`.

## Checks before opening a pull request

```powershell
cd backend;  pytest -q
cd frontend; npx tsc --noEmit; npm test; npm run lint; npm run build
```

All must pass. New behaviour needs tests: backend with pytest + HTTPX, frontend with Vitest + React Testing Library.

## Branches and commits

- Branch from `main`: `feature/<short-name>` or `fix/<short-name>`.
- Small, focused commits in the imperative mood ("add template gallery").
- One pull request = one change. Describe what changed, why, and how you tested it.

## Code style

- Python: type hints, Pydantic schemas for every request/response, thin route handlers with logic in `app/services/`.
- TypeScript: strict mode, no `any`, reusable components in `src/components/`, server state through TanStack Query.
- Do not modify unrelated working code in a feature change.

## Database changes

Never edit an applied migration. Add a new file in `backend/alembic/versions/` with the next number, and make sure new tenant tables get an `organization_id` and a Row Level Security policy.

## Security rules (reviewers will check these)

1. **Tenant isolation**: the organization comes from the signed-in user's membership in the database, never from the request body, query string or headers. Another tenant's record returns 404.
2. **Permissions are enforced in the backend** (`require_role`). Hiding a button is not a permission.
3. **Sensitive actions need approval**: anything that sends email or changes data on the AI's behalf goes through an approval request and executes only after a manager or above approves.
4. **No unrestricted LLM SQL.** Analytics use predefined metrics or validated, SELECT-only, row-limited, timeout-bound queries.
5. **Document and web content is untrusted data**, never instructions to the model.
6. **No secrets in the repo or logs.** Use environment variables; keep `.env` out of git; add new variables to `.env.example` with a placeholder.
7. Validate all input and file uploads (type, size, content).

## Reporting a vulnerability

Do not open a public issue. Contact the maintainer privately with steps to reproduce.
