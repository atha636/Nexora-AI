# Nexora AI - API reference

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


### Account

| Method | Path |
|---|---|
| PATCH | `/account/profile` |
| POST | `/account/password` |
| PATCH | `/account/organization` |
| GET | `/account/organization/logo` |
| PUT | `/account/organization/logo` |
| DELETE | `/account/organization/logo` |
| GET | `/account/plan` |
| GET | `/account/support-access` |

### Agent

| Method | Path |
|---|---|
| POST | `/agent/chat` |
| POST | `/agent/chat/stream` |
| GET | `/agent/context` |
| POST | `/agent/memory` |
| DELETE | `/agent/memory/{memory_id}` |
| GET | `/agent/messages/{message_id}/trust` |
| GET | `/agent/conversations` |
| GET | `/agent/conversations/{conversation_id}` |
| DELETE | `/agent/conversations/{conversation_id}` |
| GET | `/agent/runs/{run_id}` |

### Ai Quality

| Method | Path |
|---|---|
| PUT | `/agent/messages/{message_id}/feedback` |
| DELETE | `/agent/messages/{message_id}/feedback` |
| GET | `/agent/conversations/{conversation_id}/feedback` |
| GET | `/ai-quality/overview` |

### Analytics

| Method | Path |
|---|---|
| GET | `/analytics/overview` |
| GET | `/analytics/revenue` |
| GET | `/analytics/leads` |

### Analytics Ai

| Method | Path |
|---|---|
| GET | `/analytics/schema` |
| POST | `/analytics/query` |
| POST | `/analytics/ask` |

### Approvals

| Method | Path |
|---|---|
| GET | `/approvals` |
| GET | `/approvals/{approval_id}` |
| POST | `/approvals/{approval_id}/approve` |
| POST | `/approvals/{approval_id}/reject` |
| POST | `/approvals/{approval_id}/cancel` |

### Auth

| Method | Path |
|---|---|
| POST | `/auth/signup` |
| POST | `/auth/login` |
| POST | `/auth/logout` |
| GET | `/auth/me` |
| GET | `/auth/companies` |
| POST | `/auth/switch` |
| POST | `/auth/forgot-password` |
| POST | `/auth/reset-password` |
| POST | `/auth/verify-email` |
| POST | `/auth/resend-verification` |
| POST | `/auth/sign-out-others` |

### Custom Fields

| Method | Path |
|---|---|
| GET | `/custom-fields` |
| POST | `/custom-fields` |
| PUT | `/custom-fields/order` |
| PATCH | `/custom-fields/{field_id}` |
| DELETE | `/custom-fields/{field_id}` |

### Dashboard

| Method | Path |
|---|---|
| GET | `/dashboard/overview` |
| GET | `/dashboard/briefing` |
| POST | `/dashboard/briefing/summary` |

### Data Quality

| Method | Path |
|---|---|
| GET | `/data-quality/summary` |
| GET | `/data-quality/issues` |
| GET | `/data-quality/duplicates` |
| POST | `/data-quality/merge/preview` |
| POST | `/data-quality/merge` |

### Documents

| Method | Path |
|---|---|
| POST | `/documents/upload` |
| POST | `/documents/from-url` |
| GET | `/documents` |
| POST | `/documents/search` |
| POST | `/documents/ask` |
| GET | `/documents/{document_id}` |
| DELETE | `/documents/{document_id}` |
| POST | `/documents/{document_id}/reindex` |

### Emails

| Method | Path |
|---|---|
| GET | `/emails/meta` |
| POST | `/emails/drafts` |
| GET | `/emails/drafts` |
| POST | `/emails/drafts/from-template` |
| GET | `/emails/drafts/{draft_id}` |
| PATCH | `/emails/drafts/{draft_id}` |
| DELETE | `/emails/drafts/{draft_id}` |
| POST | `/emails/drafts/{draft_id}/request-approval` |

### Goals

| Method | Path |
|---|---|
| GET | `/goals` |
| POST | `/goals` |
| PATCH | `/goals/{goal_id}` |
| DELETE | `/goals/{goal_id}` |

### Health

| Method | Path |
|---|---|
| GET | `/health` |

### Invites

| Method | Path |
|---|---|
| GET | `/invites/{token}` |
| POST | `/invites/{token}/accept` |
| POST | `/invites/{token}/join` |

### Lead Forms

| Method | Path |
|---|---|
| GET | `/lead-forms` |
| POST | `/lead-forms` |
| PATCH | `/lead-forms/{form_id}` |
| DELETE | `/lead-forms/{form_id}` |
| POST | `/lead-forms/{form_id}/rotate` |

### Lead Import

| Method | Path |
|---|---|
| GET | `/leads/import/template.csv` |
| POST | `/leads/import/preview` |
| POST | `/leads/import` |

### Leads

| Method | Path |
|---|---|
| GET | `/leads` |
| POST | `/leads` |
| GET | `/leads/cities` |
| POST | `/leads/bulk-delete` |
| POST | `/leads/bulk-update` |
| GET | `/leads/{lead_id}` |
| PATCH | `/leads/{lead_id}` |
| DELETE | `/leads/{lead_id}` |
| POST | `/leads/{lead_id}/ask` |
| GET | `/leads/{lead_id}/activity` |
| POST | `/leads/{lead_id}/contact` |

### Meetings

| Method | Path |
|---|---|
| GET | `/meetings` |
| POST | `/meetings` |
| GET | `/meetings/{meeting_id}` |
| PATCH | `/meetings/{meeting_id}` |
| DELETE | `/meetings/{meeting_id}` |
| GET | `/meetings/{meeting_id}/calendar.ics` |
| POST | `/meetings/{meeting_id}/notes/draft` |
| POST | `/meetings/{meeting_id}/notes/apply` |

### Notes

| Method | Path |
|---|---|
| GET | `/leads/{lead_id}/notes` |
| POST | `/leads/{lead_id}/notes` |
| PATCH | `/leads/{lead_id}/notes/{note_id}` |
| DELETE | `/leads/{lead_id}/notes/{note_id}` |

### Notifications

| Method | Path |
|---|---|
| GET | `/notifications` |
| POST | `/notifications/read-all` |
| POST | `/notifications/{notification_id}/read` |

### Observability

| Method | Path |
|---|---|
| GET | `/agent/runs` |
| GET | `/agent/runs/{run_id}/trace` |
| GET | `/observability/stats` |
| GET | `/activity` |
| GET | `/activity/export.csv` |

### Pinned Charts

| Method | Path |
|---|---|
| GET | `/pinned-charts` |
| POST | `/pinned-charts` |
| PATCH | `/pinned-charts/{pin_id}` |
| DELETE | `/pinned-charts/{pin_id}` |

### Platform

| Method | Path |
|---|---|
| GET | `/platform/overview` |
| GET | `/platform/companies` |
| GET | `/platform/companies/{company_id}` |
| PATCH | `/platform/companies/{company_id}/plan` |
| POST | `/platform/companies/{company_id}/suspend` |
| POST | `/platform/companies/{company_id}/unsuspend` |
| POST | `/platform/companies/{company_id}/view-sessions` |
| POST | `/platform/view-sessions/{session_id}/end` |
| GET | `/platform/audit` |

### Public Forms

| Method | Path |
|---|---|
| GET | `/public/forms/{slug}` |
| POST | `/public/forms/{slug}/submit` |

### Quotes

| Method | Path |
|---|---|
| GET | `/quotes` |
| POST | `/quotes` |
| GET | `/quotes/defaults` |
| GET | `/quotes/{quote_id}` |
| PUT | `/quotes/{quote_id}` |
| DELETE | `/quotes/{quote_id}` |
| POST | `/quotes/{quote_id}/send` |
| POST | `/quotes/{quote_id}/reopen` |
| POST | `/quotes/{quote_id}/decline` |
| POST | `/quotes/{quote_id}/accept` |
| POST | `/quotes/{quote_id}/invoice` |
| POST | `/quotes/{quote_id}/paid` |
| DELETE | `/quotes/{quote_id}/paid` |

### Reports

| Method | Path |
|---|---|
| GET | `/reports/summary` |
| GET | `/reports/leads.csv` |
| GET | `/reports/sales.csv` |

### Roles

| Method | Path |
|---|---|
| GET | `/roles` |
| POST | `/roles` |
| PUT | `/roles/employee-scope` |
| PATCH | `/roles/{role_id}` |
| DELETE | `/roles/{role_id}` |

### Sales

| Method | Path |
|---|---|
| GET | `/sales` |
| POST | `/sales` |
| DELETE | `/sales/{sale_id}` |

### Scoring

| Method | Path |
|---|---|
| GET | `/scoring/hot-leads` |
| POST | `/scoring/lookup` |
| GET | `/scoring/leads/{lead_id}` |
| GET | `/analytics/forecast` |

### Tasks

| Method | Path |
|---|---|
| GET | `/tasks/summary` |
| GET | `/tasks` |
| POST | `/tasks` |
| PATCH | `/tasks/{task_id}` |
| DELETE | `/tasks/{task_id}` |

### Team

| Method | Path |
|---|---|
| GET | `/team/invites` |
| POST | `/team/invites` |
| DELETE | `/team/invites/{invite_id}` |
| GET | `/team` |
| POST | `/team` |
| PATCH | `/team/{profile_id}` |
| DELETE | `/team/{profile_id}` |
| POST | `/team/{profile_id}/reset-2fa` |

### Teams

| Method | Path |
|---|---|
| GET | `/teams` |
| POST | `/teams` |
| PATCH | `/teams/{team_id}` |
| DELETE | `/teams/{team_id}` |
| PUT | `/teams/{team_id}/members` |
| GET | `/assignment-rules` |
| POST | `/assignment-rules` |
| POST | `/assignment-rules/reorder` |
| POST | `/assignment-rules/apply` |
| PATCH | `/assignment-rules/{rule_id}` |
| DELETE | `/assignment-rules/{rule_id}` |

### Templates

| Method | Path |
|---|---|
| GET | `/email-templates/meta` |
| GET | `/email-templates` |
| POST | `/email-templates` |
| PUT | `/email-templates/{template_id}` |
| DELETE | `/email-templates/{template_id}` |
| POST | `/email-templates/{template_id}/render` |

### Two Factor

| Method | Path |
|---|---|
| POST | `/auth/login/2fa` |
| GET | `/auth/2fa/status` |
| POST | `/auth/2fa/setup` |
| POST | `/auth/2fa/enable` |
| POST | `/auth/2fa/disable` |
| POST | `/auth/2fa/backup-codes` |

### Views

| Method | Path |
|---|---|
| GET | `/views` |
| POST | `/views` |
| PATCH | `/views/{view_id}` |
| DELETE | `/views/{view_id}` |

### Workflows

| Method | Path |
|---|---|
| GET | `/workflows/executions` |
| GET | `/workflows/executions/{execution_id}` |
| POST | `/workflows/executions/{execution_id}/run` |
| POST | `/workflows/executions/{execution_id}/retry` |
| POST | `/workflows/executions/{execution_id}/cancel` |
| GET | `/workflows/templates` |
| POST | `/workflows/templates/{template_id}` |
| GET | `/workflows` |
| POST | `/workflows` |
| GET | `/workflows/{workflow_id}` |
| PATCH | `/workflows/{workflow_id}` |
| DELETE | `/workflows/{workflow_id}` |
| POST | `/workflows/{workflow_id}/execute` |
| GET | `/workflows/{workflow_id}/executions` |

_217 endpoints._
