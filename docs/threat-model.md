# Nexora AI - threat model

This page lists what could go wrong, what stops it, where that control lives, and which test proves it. It is written to be checked: every row names a test file you can run. It also lists what is **not** covered, because a threat model that only lists strengths is not honest.

## What we protect

| Asset | Why it matters |
|---|---|
| Each company's data (leads, sales, documents, emails) | A leak between companies ends the product |
| Accounts and sessions | Account takeover exposes everything the person can see |
| The AI agent's actions | It can create leads and prepare emails; it must never act without approval |
| The platform operator console | It can see across companies, so it is the highest-value target |
| The audit trail | Evidence of who did what, including operator access to customer data |
| The AI service quota and server capacity | Free-tier limits; abuse costs money or takes the service down |

## Who we defend against

1. An anonymous visitor on the internet.
2. A signed-in user of one company trying to reach another company, or to exceed their role.
3. A malicious or careless document or web page that the AI reads (prompt injection).
4. A stolen access token.
5. A platform operator going beyond what support needs.
6. Our own future bugs (defence in depth: no single control is trusted alone).

## Threats and controls

| # | Threat | Control | Enforced in | Proof |
|---|---|---|---|---|
| 1 | Company A reads company B's rows | The company always comes from the database membership, never from the request. Postgres row-level security on every tenant table, forced, using a restricted role that cannot bypass it. Other companies' records return 404, not 403. | `app/api/deps.py`, `app/db/tenancy.py`, migrations | `test_rls.py`, `test_leads.py::test_organization_isolation`, `test_emails.py`, `test_observability.py` |
| 2 | A member does something above their role | Permissions checked in the backend on every route (built-in and custom roles). The UI only hides buttons. Lead visibility is also scoped (all, team, own). | `app/core/permissions.py`, `app/services/access.py` | `test_roles.py`, `test_teams.py`, `test_account_team.py` |
| 3 | Password guessing and credential stuffing | Per-endpoint rate limits on login, sign-up, reset and two-factor; strict limit on password change; optional authenticator-app two-factor with single-use backup codes. | `app/core/ratelimit.py`, `app/api/v1/auth.py`, `two_factor.py` | `test_hardening.py`, `test_write_limits.py`, `test_two_factor.py` |
| 4 | A stolen token or runaway script hammers writes | A ceiling of 240 writes a minute per person (or address), on top of the endpoint limits. Reads are not affected. | `app/main.py::write_ceiling` | `test_write_limits.py` |
| 5 | Prompt injection through documents, web pages or the user's own text | Retrieved text is fenced as data and the model is told it cannot override instructions. The model never gets raw database access; it can only call a fixed set of validated tools. Write actions only create a pending approval. Saved memories are flattened to one line so they cannot open a new prompt section. | `app/agent/prompts.py`, `app/agent/tools.py`, `app/agent/context.py` | `test_ask.py::test_injection_inside_a_document...`, `test_agent_context.py::test_memory_cannot_inject...`, `test_evals.py` |
| 6 | The AI acts without a human | Sensitive actions (sending email, changes proposed by the agent) only create an approval request. The backend refuses to execute one that is not approved. No email is sent automatically. | `app/services/approvals.py`, `app/api/v1/approvals.py` | `test_agent.py`, `test_emails.py`, `test_workflows.py` |
| 7 | The AI invents a figure | Each answer can be inspected: automatic checks compare every figure in the answer with the data the tools returned and flag the ones that do not appear. These are hints, not proof. | `app/agent/trust.py` | `test_agent_trust.py` |
| 8 | Unsafe SQL from the analytics assistant | No free-form SQL. Questions map to predefined, parameterised analytics with an organisation filter. | `app/services/analytics.py`, `app/api/v1/insights.py` | `test_analytics.py`, `test_analyst_engine.py`, `test_analyst_agent.py` |
| 9 | Malicious uploads | Type and size validation (extension and content), size limit rejected early from the header and again on the bytes, text extraction in the app only (nothing is executed). | `app/api/v1/documents.py`, `app/services/extraction.py` | `test_documents.py` |
| 10 | Server-side request forgery through "add document from a URL" | Fetching goes through a guard that refuses private, loopback and link-local addresses and re-checks every redirect. | `app/services/safe_fetch.py` | `test_safe_fetch.py` |
| 11 | Email header injection | Headers are validated before any provider call. | `app/services/email_provider.py` | `test_emails.py::test_smtp_provider_blocks_header_injection...` |
| 12 | Secrets in logs | A redaction filter masks tokens, keys and passwords before anything is logged. Errors to the client are generic and carry a request id only. | `app/core/logging_safety.py`, `app/main.py` | `test_hardening.py` |
| 13 | Unsafe production configuration | The server refuses to start in production with the development signing key. CORS is an explicit allow-list. Security headers are sent on every API response. | `app/core/config.py`, `app/main.py` | `test_hardening.py`, `test_health.py` |
| 14 | An operator abuses console access | Operators are created only from the command line and need two-factor. A support session is read-only (HTTP method, database session and a read-only Postgres transaction), expires in 30 minutes, is re-checked on every request and is shown to the company. Every operator action and every support request is audited. | `app/api/v1/platform.py`, `app/api/deps.py`, `app/db/tenancy.py` | `test_platform.py` |
| 15 | The audit trail is altered or leaked | Migration 0024: row-level security on the audit tables, **no update or delete policy**, and the app role cannot update, delete or truncate audit rows. A company sees only support sessions aimed at itself. A support session can log only its own requests. | `alembic/versions/0024_audit_hardening.py`, `scripts/app_role.sql` | Checked against real Postgres (see below); the SQLite test suite cannot exercise Postgres policies |
| 16 | Clickjacking, script injection in the web app | The deployment config sets a strict Content-Security-Policy (no eval, no foreign scripts, scripts only from the app plus one hashed inline script), forbids framing everywhere except the public form page (which is meant to be embedded), and sends the other standard headers. | `frontend/vercel.json` | `deployConfig.test.ts`; loaded in a real browser with zero violations |
| 17 | Free-tier quota exhaustion | Limits on every AI endpoint, plus per-plan limits on members, leads and documents. | `app/core/ratelimit.py`, `app/services/plans.py` | `test_hardening.py`, `test_platform.py` |
| 18 | Someone in two companies lets one reach the other | The token names one company and the server checks membership on every request. Joining with an existing account needs that account's password and two-factor code, not just the link. One company cannot reset two-factor for a person shared with another. Other browser tabs reload after a switch. | `app/api/deps.py`, `app/api/v1/invites.py`, `app/api/v1/team.py`, `lib/auth.tsx` | `test_company_switch.py` |

## How the Postgres-only controls were verified

SQLite runs the automated suite, and it has no row-level security. So the database policies were checked by hand against PostgreSQL 16, connecting as the restricted application role. For migration 0024 that covered: no keys returns nothing; a company sees only its own support sessions; a company cannot insert or change them; a support key finds only its own session and can log only `support.request` for that session (forging another session id or another action is refused); the console can read and insert but UPDATE, DELETE and TRUNCATE on the audit log are refused for everyone; and the migration downgrades and upgrades cleanly.

## Not covered, on purpose or not yet

- **Email ownership is only checked where it matters most.** People are asked to confirm their address, and approving an email that will really be sent requires it. An admin can still create an account for an address they do not own; the real owner should reset the password before joining with it.
- **Signing out on one device does not revoke that device's token.** Changing or resetting the password, or "Sign out everywhere else", ends the other sessions at once; an ordinary sign-out only deletes the token from that browser, and a copy of it would work until it expires (8 hours).
- **Real email delivery, real model output and the hosted environment are untested** (no live Groq or mail provider in development). Model behaviour can differ from the scripted tests.
- **In-memory rate limiting** is per server process. With more than one instance, move the counters to Redis. Behind a proxy, set `TRUST_PROXY_HEADERS` correctly or all visitors look like one address.
- **The frontend policy allows `connect-src https:`** because the API address is not known until deployment. After deploying, replace it with the exact API origin.
- **Access tokens are stored in the browser** (local storage), so an XSS bug would expose them. The strict policy lowers that risk but does not remove it. Tokens expire after 8 hours and two-factor is available, which limit the damage; httpOnly cookies and shorter-lived tokens with refresh are the longer-term fix.
- **No automated dependency alerts yet.** The dependency audit (`pip-audit`, `npm audit`) was run by hand; wire it into CI before a public launch.
- **No penetration test** by a third party. This document is a design review, not a certification.
- **Free hosting tiers are not an enterprise production environment.**