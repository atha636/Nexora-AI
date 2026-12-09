# Nexora AI - API reference

Base path: `/api/v1`. Interactive docs (Swagger UI) are served at `/docs` and the OpenAPI schema at `/openapi.json` when the backend runs; they are the source of truth for request and response bodies.

## Conventions

- **Auth**: `Authorization: Bearer <token>` from `POST /auth/login`. Only `/health` and `/public/*` need no token (plus signup, login and password reset).
- **Tenancy**: the organization is taken from the signed-in user's membership; never send an organization id. Another tenant's record returns `404`.
- **Roles**: `employee < manager < admin < owner`. Insufficient role returns `403`.
- **Errors**: JSON `{"detail": ...}`; `401` unauthenticated, `403` forbidden, `404` not found, `422` validation, `429` rate limited, `503` AI not configured.
- **Pagination**: list endpoints take `page`/`page_size` style parameters; see `/docs`.
- **Approvals**: endpoints that would send email or change data on the AI's behalf create an approval request first; nothing executes until it is approved.

## Endpoints

### Account

| Method | Path |
|---|---|
| PATCH | `/account/profile` |
| POST | `/account/password` |
| PATCH | `/account/organization` |

### Agent

| Method | Path |
|---|---|
| POST | `/agent/chat` |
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
| POST | `/auth/forgot-password` |
| POST | `/auth/reset-password` |

### Dashboard

| Method | Path |
|---|---|
| GET | `/dashboard/overview` |
| GET | `/dashboard/briefing` |
| POST | `/dashboard/briefing/summary` |
| GET | `/analytics/overview` |
| GET | `/analytics/revenue` |
| GET | `/analytics/leads` |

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

### Email Templates

| Method | Path |
|---|---|
| GET | `/email-templates/meta` |
| GET | `/email-templates` |
| POST | `/email-templates` |
| PUT | `/email-templates/{template_id}` |
| DELETE | `/email-templates/{template_id}` |
| POST | `/email-templates/{template_id}/render` |

### Emails

| Method | Path |
|---|---|
| GET | `/emails/meta` |
| POST | `/emails/drafts` |
| POST | `/emails/drafts/from-template` |
| GET | `/emails/drafts` |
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

### Insights

| Method | Path |
|---|---|
| GET | `/analytics/schema` |
| POST | `/analytics/query` |
| POST | `/analytics/ask` |

### Lead Contact

| Method | Path |
|---|---|
| POST | `/leads/{lead_id}/contact` |

### Lead Forms

| Method | Path |
|---|---|
| GET | `/lead-forms` |
| POST | `/lead-forms` |
| PATCH | `/lead-forms/{form_id}` |
| POST | `/lead-forms/{form_id}/rotate` |
| DELETE | `/lead-forms/{form_id}` |

### Lead Import

| Method | Path |
|---|---|
| GET | `/leads/import/template.csv` |
| POST | `/leads/import/preview` |
| POST | `/leads/import` |

### Lead Notes

| Method | Path |
|---|---|
| GET | `/leads/{lead_id}/notes` |
| POST | `/leads/{lead_id}/notes` |
| PATCH | `/leads/{lead_id}/notes/{note_id}` |
| DELETE | `/leads/{lead_id}/notes/{note_id}` |

### Leads

| Method | Path |
|---|---|
| GET | `/leads` |
| GET | `/leads/cities` |
| POST | `/leads` |
| POST | `/leads/bulk-delete` |
| POST | `/leads/bulk-update` |
| GET | `/leads/{lead_id}` |
| PATCH | `/leads/{lead_id}` |
| DELETE | `/leads/{lead_id}` |
| POST | `/leads/{lead_id}/ask` |
| GET | `/leads/{lead_id}/activity` |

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

### Public Forms

| Method | Path |
|---|---|
| GET | `/public/forms/{slug}` |
| POST | `/public/forms/{slug}/submit` |

### Reports

| Method | Path |
|---|---|
| GET | `/reports/summary` |
| GET | `/reports/leads.csv` |
| GET | `/reports/sales.csv` |

### Sales

| Method | Path |
|---|---|
| GET | `/sales` |
| POST | `/sales` |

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
| GET | `/team` |
| POST | `/team` |
| PATCH | `/team/{profile_id}` |
| DELETE | `/team/{profile_id}` |
| POST | `/team/{profile_id}/reset-2fa` |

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
