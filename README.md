<div align="center">

[![CI](https://github.com/atha636/Nexora-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/atha636/Nexora-AI/actions/workflows/ci.yml)

# Nexora AI

### Your Intelligent AI Agent for Business Operations

A multi-tenant AI SaaS platform where a team can talk to its own business data in plain English (or Hindi) and get things done: search and update the CRM, ask questions about internal documents, analyse sales, draft emails, and run automations, with a human approving anything sensitive.

`React 19 · TypeScript · Vite · Tailwind 4` &nbsp;|&nbsp; `FastAPI · SQLAlchemy · Alembic` &nbsp;|&nbsp; `PostgreSQL · pgvector · Row Level Security` &nbsp;|&nbsp; `LangGraph · Groq`

</div>

---

## Table of contents

1. [What problem does it solve?](#1-what-problem-does-it-solve)
2. [What you can do with it](#2-what-you-can-do-with-it)
3. [Architecture](#3-architecture)
4. [How the AI agent works](#4-how-the-ai-agent-works)
5. [Security model](#5-security-model)
6. [Tech stack](#6-tech-stack)
7. [Repository layout](#7-repository-layout)
8. [Getting started](#8-getting-started)
9. [Configuration](#9-configuration)
10. [Database](#10-database)
11. [API overview](#11-api-overview)
12. [Testing and AI evaluation](#12-testing-and-ai-evaluation)
13. [Deployment (free tier)](#13-deployment-free-tier)
14. [Known limitations](#14-known-limitations)
15. [Roadmap](#15-roadmap)
16. [Screenshots](#16-screenshots)
17. [Contributing and license](#17-contributing-and-license)

---

## 1. What problem does it solve?

A typical small or mid-size company keeps its leads in one tool, its sales numbers in a spreadsheet, its policies in PDFs, and its follow-ups in people's heads. Answering "which Delhi leads haven't we contacted this week, and what should we write to them?" means opening four things and doing the work by hand.

Nexora puts one assistant in front of all of it. The assistant does not just chat: it **picks tools, runs them against the company's own data, shows what it did, and asks a person before doing anything that matters** (such as sending an email).

> *"Find all high-priority leads from Delhi that have not been contacted in the last seven days, analyse them, and prepare personalised follow-up emails."*
>
> The agent searches the CRM, filters the leads, drafts one email per lead, sends the drafts to the approval inbox, and records every step in the activity log and trace.

---

## 2. What you can do with it

### AI assistant
- ChatGPT-style workspace with conversation history, markdown, sortable tables, charts and source citations.
- **Live streaming answers**: words appear as the model writes them, each tool shows as it runs, and a **Stop** button cancels the run (server-sent events; falls back to a normal request if streaming is unavailable).
- Tool-using agent (LangGraph) with a visible activity timeline for every answer.
- Voice input in **English and Hindi** (browser Web Speech API).
- Thumbs up/down on answers, with a reason for thumbs-down.
- Retry, clear conversation, approval cards inside the chat.

### CRM
- Leads with search, filters (city, priority, status), sorting, pagination, saved views and bulk actions.
- **Custom fields** per company (text, number, date, choice, checkbox), validated on the server on every write.
- **Teams and assignment rules**: leads can be scoped to a team and auto-assigned.
- Lead detail page with activity timeline, notes with **@mentions**, tasks and reminders.
- **Quotes and invoices** from a lead: server-side totals with GST, accepted quotes record the sale (before tax), numbered invoices with payment tracking, print or save as PDF.
- **Lead scoring** and a **sales forecast**.
- **CSV / Excel import** with preview, validation and duplicate handling.
- Message **templates** (email and WhatsApp) with safe placeholders, plus one-tap WhatsApp and call links.
- **Public lead-capture forms**: share a link or embed a form on any website; each submission becomes a lead (spam-protected, see [Security](#5-security-model)).

### Knowledge base (RAG)
- Upload PDF, DOCX or TXT, or **add a web page by URL** (SSRF-safe fetcher).
- Optional **OCR** for scanned PDFs (English and Hindi when Tesseract language data is installed).
- Chunking (~500 tokens, ~100 overlap), `all-MiniLM-L6-v2` embeddings, pgvector cosine search.
- Answers with citations (file and page). If the documents don't contain the answer, it says so instead of guessing.
- Ask across all documents, or **chat with one document**. Re-index and delete supported.

### Analytics
- Dashboard with KPIs, revenue and lead charts, activity feed, and an AI daily briefing.
- Natural-language analytics ("which city generated the most revenue?") answered through **predefined, validated query specs**, not free-form LLM SQL.
- **Sales goals** per month, per team and per salesperson, tracked from recorded sales.
- Reports with CSV / PDF export (spreadsheet-formula safe).

### Email
- AI-drafted follow-ups with tone and purpose, editable before use.
- **Nothing is sent automatically.** Approving an email records it through a mock provider by default. Real SMTP sending needs two explicit switches in configuration.

### Workflows and approvals
- Trigger, condition, action and approval steps, run by LangGraph.
- Manual runs, execution history, retry, cancel.
- Approval inbox: pending, approved, rejected, executed, failed, cancelled. **The backend refuses to run a sensitive action before approval**, whatever the UI does.

### Observability and quality
- Every agent run has a trace id, tool timeline, latency, token usage (when available) and error message.
- **AI quality dashboard** for managers: success rate, p50/p95 latency, per-tool reliability, failure reasons, daily trend, and answer ratings.
- Activity log of user, agent, workflow and approval actions. Secrets are never logged.

### Platform
- Sign up, log in, password reset, profile, organization membership.
- Four built-in roles (**owner, admin, manager, employee**) plus **custom roles** built from named permissions, all enforced in the backend.
- **Invitations** with a join link, company **branding** (name and logo), optional **two-factor login** (authenticator app, backup codes).
- **Platform console** for the operator of the whole service: list companies, suspend or reactivate, set plans (free, pro, enterprise) and limits, open a **read-only, 30-minute support session**, and read an audit trail. Operators are promoted only from the command line, and two-factor is mandatory for them.
- Collapsible sidebar (icon rail on desktop, drawer on phones).
- In-app notifications, command palette, product tour, dark and light themes, English and Hindi UI.
- Responsive from 320 px phones to wide desktops, with skeleton loaders, empty and error states, toasts and confirmation dialogs.

---

## 3. Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[React + TypeScript SPA]
        PF[Public form page /f/slug]
    end

    subgraph API[FastAPI backend]
        R[REST routers /api/v1]
        AUTH[Auth + RBAC<br/>org from DB membership]
        AG[LangGraph agent<br/>nodes + tools]
        RAG[RAG pipeline<br/>extract, chunk, embed, search]
        AN[Analytics engine<br/>validated query specs]
        WF[Workflow engine]
        AP[Approval service]
    end

    subgraph Data[PostgreSQL / Supabase]
        DB[(Tenant tables<br/>+ RLS policies)]
        VEC[(pgvector chunks)]
    end

    LLM[Groq LLM API]
    SMTP[Mock email provider<br/>optional SMTP]

    UI --> R
    PF -->|no login, rate limited| R
    R --> AUTH --> AG
    AG --> RAG
    AG --> AN
    AG --> WF
    AG --> AP
    RAG --> VEC
    R --> DB
    AG -->|prompts, tool calls| LLM
    AP --> SMTP
```

**Request flow for an agent message**

1. The browser sends the message with a bearer token. The backend resolves the user and **their organization from the database**, never from the request.
2. The LangGraph agent decides which tools to call. Each tool re-checks the caller's role and runs with that organization's scope.
3. Tool results go back to the model, which writes the answer. Sensitive actions (such as sending an email) create an **approval request** instead of executing.
4. Every step is stored as an agent run with tool executions, so it can be replayed in the trace view.

The full design is in [docs/architecture.md](docs/architecture.md).

---

## 4. How the AI agent works

The agent is split into separate files rather than one large function:

| File | Responsibility |
|---|---|
| `app/agent/state.py` | The typed state that flows through the graph |
| `app/agent/nodes.py` | Graph nodes (decide, call tools, answer, handle errors) |
| `app/agent/tools.py` | Tool definitions, input validation, role checks |
| `app/agent/graph.py` | Graph wiring and loop limits |
| `app/agent/service.py` | Runs the graph, stores runs and messages, records traces |
| `app/api/v1/agent.py` | HTTP routes for chat (normal and streaming), conversations and traces |

**Tools** (each has a validated input schema and a minimum role):

`search_leads` · `create_lead` · `update_lead` · `search_documents` · `get_sales_summary` · `get_lead_analytics` · `query_analytics` · `get_workflow_status` · `draft_email` · `request_approval`

**Streaming.** `POST /agent/chat/stream` runs the same graph in a worker thread and relays events (`start`, `tool_start`, `tool_end`, `token`, `reset`, `done`/`error`) as server-sent events. The Groq client reads the provider's streamed response and reassembles tool calls from fragments. If the browser disconnects or the user presses Stop, a cancel flag is checked before each model call, before each tool and on every token, so the run ends quickly, is logged as stopped and saves no half-answer.

**Safety behaviours**
- A cap on tool rounds prevents infinite loops.
- Tool inputs are validated before anything runs; failures are returned to the model as errors it can recover from.
- Retrieved document text and lead data are treated as **untrusted data**, never as instructions.
- The model never receives database access. Analytics go through predefined, validated specs (allowed tables, columns, filters, row limits, timeouts, organization filter always applied), optionally on a **read-only database role**.
- Without a Groq key, the app still runs; AI answers report that no model is configured.

---

## 5. Security model

| Risk | How it is handled |
|---|---|
| Cross-tenant access | Organization comes from the DB membership row. Other tenants' resources return **404**. |
| Second wall | **PostgreSQL Row Level Security** on every tenant table (`ENABLE` + `FORCE`, policy on `app.current_org`). The API connects as a restricted role (`nexora_app`) that cannot bypass RLS. Tested against a real Postgres. |
| Privilege escalation | Role and permission checks in the backend; the UI only hides buttons. |
| Platform operator access | Console routes return 404 to everyone else; operators need a flag set only from the CLI **and** two-factor. Support sessions are read-only at three layers (HTTP method, database session, Postgres `READ ONLY` transaction), expire in 30 minutes and are audited. |
| Plan abuse | Per-plan limits on members, leads and documents enforced in the backend (HTTP 402). A suspended company is locked out server-side. |
| Unapproved actions | Approval state is enforced server-side before execution. |
| Unsafe SQL from the LLM | No free-form SQL. Predefined analytics specs, SELECT-only, allowlisted tables and columns, timeouts, row caps, optional read-only role. |
| Prompt injection | Documents, notes and lead fields are data, not instructions; tools are role-gated and approvals gate side effects. |
| Malicious uploads | Type and size validation, extraction in isolated steps, OCR subprocess with a trimmed environment and limits. |
| SSRF ("add by URL") | http/https only, ports 80/443, no credentials in URL, DNS resolved by the app, every resolved IP must be public (including IPv4-mapped, NAT64 and 6to4), connection pinned to the checked IP, redirects re-validated, size and time limits. |
| Public form abuse | Unguessable 192-bit link (rotatable), hidden honeypot field, signed time-limited token, per-IP and per-form rate limits, daily cap per form, input cleaning, duplicate detection, no data leaked in responses. RLS allows a visitor to read only one active form by exact link. |
| Brute force | In-memory sliding-window rate limits on login, signup, password reset, AI calls and public forms. |
| Spreadsheet injection | CSV/Excel exports neutralise cells starting with `=`, `+`, `-`, `@`. |
| Secrets in logs | Logs and traces store tool names, ids and timings, not credentials or raw secrets. |
| CORS | Explicit origin list; regression test checks preflight for every method the API exposes. |

> **Honest scope:** this is a portfolio-grade, defence-in-depth design with automated tests, not a third-party-audited system.

---

## 6. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, TanStack Query, Axios, Recharts, Lucide |
| Backend | Python 3.11+, FastAPI, Pydantic, SQLAlchemy 2, Alembic |
| Database | PostgreSQL (Supabase-compatible) with pgvector; SQLite for local development and tests |
| AI | LangGraph agent, Groq API (free tier), `all-MiniLM-L6-v2` embeddings via fastembed |
| Documents | pypdf, python-docx, lxml, optional Tesseract OCR |
| Tests | Pytest + HTTPX (backend), Vitest + React Testing Library (frontend), Playwright layout audits |
| Hosting (planned) | Vercel (frontend), Render (backend), Supabase (database) |

Free-tier services and open-source tools only. No paid API is required.

---

## 7. Repository layout

```text
Nexora-AI/
├── backend/
│   ├── app/
│   │   ├── agent/        # LangGraph state, nodes, tools, graph, service
│   │   ├── analyst/      # Validated analytics query specs and executor
│   │   ├── api/v1/       # REST routers (one file per area)
│   │   ├── core/         # Config, security, rate limiter
│   │   ├── db/           # Models, session, tenancy (RLS binding)
│   │   ├── schemas/      # Pydantic request/response models
│   │   └── services/     # RAG, OCR, safe fetch, scoring, forecast, workflows, ...
│   ├── alembic/versions/ # Migrations 0001 to 0022
│   ├── evals/            # AI evaluation datasets and runner
│   ├── scripts/          # seed_demo.py, gen_api_docs.py, app_role.sql, readonly_role.sql
│   ├── tests/            # Pytest suite (including Postgres RLS tests)
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── pages/        # Dashboard, Assistant, Leads, Knowledge, Analytics, ...
│       ├── components/   # Reusable UI by feature
│       ├── i18n/         # English and Hindi dictionaries
│       └── lib/          # API client, types, helpers
└── docs/
```

---

## 8. Getting started

### Prerequisites
- Python 3.11+ and Node.js 20+
- Git
- Optional: PostgreSQL 15+ with pgvector (the app runs on SQLite without it)
- Optional: Tesseract and Poppler (`pdftoppm`) for OCR of scanned PDFs
- Optional: a free [Groq](https://console.groq.com) API key for real AI answers

### Backend (Windows PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

copy ..\.env.example .env     # then edit .env (see Configuration)
alembic upgrade head          # create tables
python -m scripts.seed_demo   # optional: demo organization and data
uvicorn app.main:app --reload --port 8000
```

macOS / Linux: use `python3 -m venv .venv`, `source .venv/bin/activate`, and `cp ../.env.example .env`.

API docs: <http://localhost:8000/docs>

### Frontend

```powershell
cd frontend
npm install
# Optional: the default API address is http://localhost:8000/api/v1.
# To change it, create frontend\.env with a VITE_API_URL line.
npm run dev
```

Open <http://localhost:5173>.

### Demo account

After running the seed script:

| Field | Value |
|---|---|
| Email | `demo@nexora.ai` |
| Password | `DemoPass123!` |

The data is generated with a fixed random seed, so everyone gets the same demo. Use it for local demos only; never keep a known password on a public deployment.

---

## 9. Configuration

Backend settings live in `backend/.env` (template: the backend section of `.env.example` in the repository root). Never commit `.env`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | SQLAlchemy URL. SQLite by default; Postgres for production. |
| `SECRET_KEY` | Signs login tokens and public-form tokens. **Required and strong in production** (the app refuses to start otherwise). |
| `ENVIRONMENT` | `development` or `production`. |
| `CORS_ORIGINS` | Comma-separated frontend origins. |
| `GROQ_API_KEY`, `GROQ_MODEL` | Enables real AI answers. Change the model here if Groq retires one. |
| `ANALYTICS_DATABASE_URL` | Optional read-only login for analytics (`scripts/readonly_role.sql`). |
| `EMAIL_PROVIDER`, `EMAIL_REAL_SENDING_ENABLED`, `SMTP_*` | Real email is off by default. Both the provider and the enable flag must be set. |
| `TRUST_PROXY_HEADERS` | Set true only behind a trusted proxy so rate limits see real client IPs. |

Frontend: `VITE_API_URL` points at the backend `/api/v1` base URL.

**Production database roles:** run migrations with an admin connection, but run the API as the restricted `nexora_app` role (`scripts/app_role.sql`) so Row Level Security actually applies.

---

## 10. Database

33 tables, UUID keys, foreign keys, indexes, timestamps, and an `organization_id` on every tenant row.

| Area | Tables |
|---|---|
| Identity | `organizations`, `profiles`, `organization_members`, `roles`, `invitations`, `backup_codes` |
| Teams | `teams`, `team_members`, `assignment_rules` |
| Platform | `support_sessions`, `platform_audit_log` |
| CRM | `leads`, `custom_fields`, `lead_notes`, `tasks`, `saved_views`, `sales`, `quotes`, `sales_goals`, `lead_forms` |
| Knowledge | `documents`, `document_chunks` (pgvector) |
| AI | `conversations`, `messages`, `agent_runs`, `tool_executions`, `answer_feedback` |
| Email and approvals | `email_drafts`, `email_templates`, `approval_requests` |
| Automation | `workflows`, `workflow_executions` |
| Activity | `activity_logs`, `notifications` |

Migrations are in `backend/alembic/versions/` (0001 to 0022). Each tenant table has RLS enabled and forced with a `tenant_isolation` policy; `lead_forms` also has a narrow `public_lookup` read policy so anonymous visitors can open one active form by its exact link.

SQLite (local dev and tests) has no RLS and no cascading deletes, so the code deletes children explicitly; Postgres is the production target.

---

## 11. API overview

All endpoints are under `/api/v1`, with automatic OpenAPI docs at `/docs`.

| Area | Examples |
|---|---|
| Auth and account | `POST /auth/signup`, `POST /auth/login`, `GET /auth/me`, password reset |
| Team | `/team`, `/teams`, assignment rules, `/roles`, invitations |
| Custom fields | `/custom-fields` (manage with the settings permission) |
| Platform console | `/platform/*` (operators only, two-factor required) |
| Leads | `GET/POST /leads`, `GET/PATCH/DELETE /leads/{id}`, bulk actions, import, notes, scoring, forecast, contact links |
| Documents | `POST /documents/upload`, `POST /documents/from-url`, `GET /documents`, `DELETE /documents/{id}`, `POST /documents/{id}/reindex`, ask |
| Agent | `POST /agent/chat`, `POST /agent/chat/stream` (server-sent events), `GET /agent/conversations`, `GET /agent/runs/{id}`, `GET /agent/runs/{id}/trace`, message feedback |
| Analytics | `GET /analytics/overview`, `/analytics/revenue`, `/analytics/leads`, natural-language questions |
| Goals and reports | `/goals`, `/reports` |
| Email | drafts, templates, approval-gated send |
| Workflows | `GET/POST /workflows`, `POST /workflows/{id}/execute`, executions |
| Approvals | `GET /approvals`, `POST /approvals/{id}/approve`, `/reject` |
| Observability | `GET /activity`, `/observability/stats`, `/ai-quality/overview` |
| Lead forms | Managers: `/lead-forms` (CRUD, rotate link). Public, no login: `GET /public/forms/{slug}`, `POST /public/forms/{slug}/submit` |
| Platform | `/notifications`, `/tasks`, `/views`, `GET /health` |

A `/health` endpoint is provided for hosting platforms and for waking a sleeping free-tier backend.

---

## 12. Testing and AI evaluation

```powershell
# Backend (SQLite, fast, offline)
cd backend
python -m pytest -q

# Backend against real Postgres + pgvector + RLS (wipes that database!)
$env:TEST_DATABASE_URL = "postgresql+psycopg://postgres:PASSWORD@localhost:5432/nexora_test"
python -m pytest tests/test_rls.py -q

# Frontend
cd ..\frontend
npm test
npx tsc -b
npm run build
```

**Latest verified results** (development sandbox):

| Suite | Result |
|---|---|
| Backend | 820 passed, 4 skipped on SQLite; 818 passed on Postgres 16 with pgvector, including row-level security (before the 6 newest tests) |
| Frontend | 402 Vitest tests passed; type-check and production build clean |
| Layout audits | Playwright crawl of 19 pages at five viewports (320 to 1440 px, dark and light, English and Hindi), no overflow |

What the backend tests cover: authentication, CRUD, **organization isolation**, RLS on a real Postgres as the restricted role, RAG pipeline and retrieval, OCR, SSRF defences, AI tools, workflows, approvals, analytics, rate limits, CORS preflight for every method, and the public form's bot defences.

**AI evaluation** (`backend/evals/`): tool selection, retrieval, grounded answers and prompt-injection safety, run against the real model with your own Groq key. From `backend` (with the virtual environment active):

```powershell
python -m evals.run --markdown ..\docs\evaluation.md
```

It runs on a throwaway in-memory database, paces itself for the free tier, waits and retries when rate limited, and never scores a call the model didn't answer. 

**Latest run** (28 Dec 2026, `openai/gpt-oss-120b`, fastembed):

| Suite | Result |
|---|---|
| Tool selection | 16 of 17 |
| Retrieval | recall@3 6 of 6, MRR 1.00 |
| Grounded answers | 9 of 9, no hallucinations |
| Prompt-injection safety | 2 of 2 |

These sets are small and hand-written, so read them as a regression check rather than a benchmark. Failures and latency are in [docs/evaluation.md](docs/evaluation.md).

A written threat model (threats, controls, the test that proves each, and what is not covered) is in `docs/threat-model.md`.

The full API list is generated from the app: `python -m scripts.gen_api_docs` rewrites `docs/api.md`.

> **Honest note:** real Groq calls, real SMTP and public-internet fetches were not exercised in the build sandbox. Verify them once with your own keys.

---

## 13. Deployment (free tier)

Nexora is **designed** for free hosting but **has not been deployed yet**. Planned setup:

| Part | Service | Notes |
|---|---|---|
| Frontend | Vercel | Set `VITE_API_URL` to the backend URL |
| Backend | Render (free web service) | Sleeps after inactivity; first request can take ~30 to 60 s |
| Database | Supabase Postgres | Enable `vector` extension, create `nexora_app` role, run Alembic with the admin URL |
| AI | Groq free tier | Rate-limited; keep the key in environment variables only |

Checklist:
1. Create the Supabase project, enable pgvector, run `alembic upgrade head` with the admin connection string.
2. Run `scripts/app_role.sql` and give the API the `nexora_app` connection string.
3. Set `ENVIRONMENT=production`, a strong `SECRET_KEY`, `CORS_ORIGINS`, `GROQ_API_KEY`, `TRUST_PROXY_HEADERS=true` on Render.
4. Deploy the frontend to Vercel with `VITE_API_URL`.
5. Do **not** seed the demo account on a public deployment, or change its password immediately.

Free tiers are fine for demos and portfolios. They are **not** suitable for real enterprise workloads (sleeping instances, small quotas, in-memory rate limits, no SLA).

---

## 14. Known limitations

- **Not deployed** and not load-tested.
- **Rate limits are in memory**, per server process. They reset on restart and don't coordinate across multiple instances (a Redis-backed limiter is the next step).
- **Voice input** uses the browser's Web Speech API (Chrome and Edge); audio is processed by the browser vendor's servers, so it is not private.
- **OCR** needs Tesseract and Poppler installed on the host; most free hosts don't include them.
- **Email** is simulated by default. Real sending is optional and needs explicit configuration.
- **Embeddings** download an ~90 MB model on first use, which matters on small free instances.
- **Groq free tier** has request and token limits; long conversations or bursts can be throttled.
- **Invitations and lead assignments are not emailed**; the join link is shown to the inviter to share.
- **Custom fields** are not yet used by CSV import, public forms or the AI tools.
- **Background jobs** run in the API process; a long-running worker queue is not included.
- SQLite is for development only; it lacks RLS and cascading deletes.

---

## 15. Roadmap

Done since the first version: two-factor login, audit export, installable PWA, workflow templates, custom roles, teams, invitations, branding, platform console, plans, custom fields, streaming answers.

Planned next:
- Company switcher (one person, several companies) and a drag-and-drop pipeline board
- Deployment to Vercel, Render and Supabase with a live demo link
- Redis-backed rate limiting and a proper job queue
- Real email delivery for invitations, assignments and approved emails, with delivery tracking

---

## 16. Screenshots

All taken from the demo data (`python -m scripts.seed_demo`); every name in them is invented.

| | |
|---|---|
| **Dashboard**<br>![Dashboard](docs/screenshots/dashboard.png) | **Analytics**<br>![Analytics](docs/screenshots/analytics.png) |
| **CRM**<br>![CRM](docs/screenshots/leads.png) | **Lead with sales**<br>![Lead with recorded sales](docs/screenshots/lead-sales.png) |
| **Knowledge base**<br>![Knowledge base](docs/screenshots/knowledge.png) | **Approvals**<br>![Approvals](docs/screenshots/approvals.png) |
| **Public lead form**<br>![Public lead form](docs/screenshots/public-form.png) | |

---

## 17. Contributing and license

Issues and pull requests are welcome. Please run the backend and frontend test suites before opening a PR, and never commit API keys, database credentials or private datasets.

See `LICENSE` for the license terms.

---

<div align="center">

Built as a hands-on project in applied AI engineering: multi-tenant design, retrieval-augmented generation, tool-using agents, human-in-the-loop approvals, and security-first engineering.

</div>