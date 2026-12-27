# Nexora AI - Architecture

Nexora AI is a multi-tenant business operations platform: a CRM, a document knowledge base, a tool-using AI agent, workflow automation and a human approval layer, all isolated per organization.

## System overview

```mermaid
flowchart LR
  U[Browser: React + TypeScript PWA] -->|HTTPS, JWT| API[FastAPI /api/v1]
  API --> DB[(Postgres / Supabase<br/>pgvector + RLS)]
  API --> LLM[Groq API]
  API --> EMB[fastembed<br/>all-MiniLM-L6-v2]
  API --> MAIL[Email provider<br/>mock by default]
  P[Public lead form] -->|no login, rate limited| API
```

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind, TanStack Query, React Router, Recharts, hand-rolled PWA |
| Backend | FastAPI, Pydantic, SQLAlchemy, Alembic |
| Database | PostgreSQL (Supabase) with pgvector and Row Level Security; SQLite for local dev/tests |
| AI | LangGraph agent, Groq LLM, fastembed embeddings, RAG with citations |

Backend layout: `app/api/v1` (thin routes) -> `app/services` (business logic) -> `app/db` (models, sessions, tenancy). The agent lives in `app/agent` (state, nodes, tools, graph, service) and analytics in `app/analyst`.

## Multi-tenancy and access control

- Every tenant table carries `organization_id`.
- One account can belong to several companies. The sign-in token names one of them, and the server checks the membership row on every request; request bodies and query strings can never choose a company. Records of other tenants return 404.
- Routes check named permissions (`require_permission`). The built-in roles (`employee`, `manager`, `admin`, `owner`) are fixed sets of them.
- Defence in depth on Postgres: Row Level Security policies (`tenant_isolation` on the `app.current_org` session setting, FORCE RLS) and a restricted application role. Public lead forms use a narrow `public_lookup` policy keyed on the form slug.
- SQLite (dev/tests) has no RLS; isolation there rests on the application layer, which the test suite covers.

## Roles, teams and companies

Beyond the four built-in roles, a company can define custom roles from named permissions; the backend checks permissions on every route. Teams scope which leads a member sees, and assignment rules route new leads. Each company can add its own lead fields (`custom_fields`, values in `leads.custom_data`, validated on every write). Invitations are join links bound to a role. Companies have a name, logo and plan (free, pro, enterprise) whose limits return HTTP 402 when exceeded.

## Platform console

A separate operator area (`/platform`). An account becomes an operator only through the command line (`python -m app.cli platform-admin add EMAIL`), and needs two-factor. Operators list and suspend companies, change plans, and open **support sessions**: a 30-minute, read-only token that is re-validated on every request. Read-only is enforced three ways: HTTP method, a database session that refuses writes, and a Postgres `READ ONLY` transaction with dedicated `platform_read` policies. Everything operators do is written to `platform_audit_log`.

## Authentication

Signup creates a user, organization and owner membership. Login returns a short-lived JWT. Optional TOTP two-factor (RFC 6238, secret encrypted at rest, single-use codes, hashed backup codes, attempt throttling). Password reset does not bypass 2FA.

## Knowledge base (RAG)

Upload (PDF/TXT/DOCX or web address) -> validation (type, size, page limits) -> text extraction (OCR fallback for scans) -> cleaning -> chunking (~250 tokens, 50 overlap, matching the embedding model's 256-token window) -> embeddings -> pgvector storage with page numbers -> cosine-similarity retrieval -> answer from Groq with citations.

Safeguards: passages below a similarity threshold never reach the model, and if nothing passes the system answers that it lacks sufficient information without calling the LLM. Answers without valid citations are rejected. Retrieved text is treated as untrusted data.

## AI agent

A LangGraph graph with separate state, nodes, tool definitions and service. Tools: `search_leads`, `create_lead`, `update_lead`, `search_documents`, `get_sales_summary`, `get_lead_analytics`, `draft_email`, `request_approval`, `get_workflow_status`.

```mermaid
flowchart TD
  A[User message] --> B[Plan / choose tool]
  B -->|tool call| C[Validate arguments]
  C --> D[Execute tool<br/>org-scoped, role-checked]
  D --> E[Record tool_execution]
  E --> B
  B -->|final answer| F[Structured response]
```

Streaming: `POST /agent/chat/stream` runs the graph in a worker thread and sends server-sent events (tool start/end, answer tokens, final result). A cancel flag, checked before every model call, tool and token, stops the run when the browser disconnects or the user presses Stop.

Loop limits stop runaway tool use; every run and tool call is recorded (`agent_runs`, `tool_executions`) with latency and token usage when available. Tools that change data or send email never act directly: they create an approval request.

## Analytics

Common questions use predefined metric functions. Free-form questions go through a validator: SELECT only, approved tables/columns, organization filter, row limit, timeout, and optionally a separate read-only database login. DDL/DML is rejected.

## Sales and revenue

Revenue everywhere is the sum of the `sales` rows. A sale can be recorded from a lead page, or when a lead is moved to "won"; marking the lead and recording the amount happen in one transaction. Crediting someone other than yourself or the lead's owner, and deleting a sale, need the `goals.manage` permission.

## Approvals and email

Statuses: pending, approved, rejected, executed, failed, cancelled. The backend refuses to execute an action whose approval is not approved by a sufficiently privileged user. Email is simulated by a mock provider by default; real SMTP needs both `EMAIL_PROVIDER=smtp` and `EMAIL_REAL_SENDING_ENABLED=true`.

## Workflows

A workflow = trigger (new lead, manual, ...) + conditions + ordered actions (draft email, update lead, request approval...). Executions are stateful, can wait for approval, be retried or cancelled, and log each step. A gallery of validated templates creates normal workflows in one click. Public-form leads do not fire workflows.

## Observability

`activity_logs` records user actions, approvals, document processing, workflow runs and errors (no secrets). The observability pages show runs, durations, tool timelines, trace IDs and stats. Audit CSV export is admin-only, bounded, formula-safe and itself logged.

## Public lead forms

Unauthenticated, so heavily defended: 192-bit slug, honeypot field, HMAC time token (min 2 s, max 2 h), per-IP and per-form rate limits, daily cap, input cleaning, duplicate detection.

## Frontend

Route-per-page with protected routes, a collapsible sidebar (icon rail on desktop, focus-trapped drawer on phones), TanStack Query for server state, reusable UI components, skeleton/empty/error states, toasts, confirm dialogs, dark theme, responsive layout. The service worker never caches `/api/` responses.

## Free-tier constraints

Render's free instance sleeps when idle (first request is slow); Supabase and Groq free tiers have storage and rate limits; the embedding model downloads on first use. This is a demo-grade deployment, not enterprise production hosting.