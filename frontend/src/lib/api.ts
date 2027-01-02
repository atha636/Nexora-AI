import { getLang } from '../i18n/core'
import axios from 'axios'
import { readEvents } from './sse'
import type {
  ApprovedNotes,
  Meeting,
  MeetingList,
  MeetingNotesDraft,
  NewMeeting,
  Company,
  DupGroup,
  IssueLead,
  MergePreview,
  QualitySummary,
  PinnedChart,
  AgentContext,
  AgentMemory,
  TrustReport,
  ApplyResult,
  AssignmentRule,
  LeadScope,
  RuleInput,
  Team,
  WorkflowTemplate,
  LoginResult,
  TwoFactorSetup,
  TwoFactorStatus,
  LeadForm,
  LeadFormInput,
  PublicFormInfo,
  PublicSubmission,
  AnswerFeedbackItem,
  FeedbackRating,
  QualityOverview,
  MessageTemplate,
  RenderedTemplate,
  TemplateInput,
  TemplateMeta,
  Goal,
  GoalMetric,
  Forecast,
  HotLead,
  LeadScore,
  LeadNote,
  ImportPreview,
  ImportResult,
  AppNotification,
  ActivityItem,
  ObservabilityStats,
  RunSummary,
  Trace,
  BriefingItem,
  Execution,
  Workflow,
  WorkflowDefinition,
  ApprovalItem,
  EmailDraft,
  EmailMeta,
  AnalyticsAnswer,
  AskResponse,
  ChatResponse,
  ConversationDetail,
  ConversationSummary,
  DocumentItem,
  SearchHit,
  DashboardOverview,
  LeadAnalytics,
  RevenueAnalytics,
  ActivityEvent,
  Lead,
  LeadInput,
  LeadList,
  LeadPriority,
  LeadQuery,
  LeadStatus,
  NewTask,
  Role,
  Task,
  TaskList,
  TaskSummary,
  RoleChoice,
  RoleOverview,
  TeamMember,
  CustomRole,
  Invite,
  InviteCreated,
  InviteInfo,
  User,
  SavedView,
  ReportSummary,
  BriefingSummary,
  ChatTurn,
  LeadAnswer,
  ViewFilters,
  CustomField,
  CustomFieldType,
  AuditList,
  CompanyDetail,
  CompanyList,
  PlanChange,
  PlanUsage,
  PlatformOverview,
  SupportAccessEntry,
  ViewSession,
  Sale,
  SaleInput,
  Quote,
  QuoteFilter,
  QuoteInput,
} from './types'

export const TOKEN_KEY = 'nexora_token'

export const tokenStore = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY)
    } catch {
      return null
    }
  },
  set: (token: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, token)
    } catch {
      /* storage unavailable: user will simply need to sign in again */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY)
    } catch {
      /* ignore */
    }
  },
}

/**
 * A platform operator "viewing as" a company holds a short-lived read-only token. It lives in sessionStorage, so it
 * belongs to this browser tab only and disappears when the tab closes; the operator's own login stays in localStorage.
 */
const SUPPORT_KEY = 'nexora_support'
export interface StoredSupport {
  token: string
  session_id: string
  expires_at: string
  organization_name: string
}
export const supportStore = {
  get: (): StoredSupport | null => {
    try {
      const raw = sessionStorage.getItem(SUPPORT_KEY)
      return raw ? (JSON.parse(raw) as StoredSupport) : null
    } catch {
      return null
    }
  },
  set: (s: StoredSupport) => {
    try {
      sessionStorage.setItem(SUPPORT_KEY, JSON.stringify(s))
    } catch {
      /* storage unavailable: the view simply won't start */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(SUPPORT_KEY)
    } catch {
      /* ignore */
    }
  },
}

// Render's free tier sleeps after inactivity; the first request can take ~30-60s.
// A generous timeout lets the UI show a "waking up" state instead of failing instantly.
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1',
  timeout: 60_000,
})

api.interceptors.request.use((config) => {
  // Console calls always use the operator's own login; everything else uses the support token while one is open.
  const support = (config.url ?? '').startsWith('/platform') ? null : supportStore.get()
  const token = support?.token ?? tokenStore.get()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

export const UNAUTHORIZED_EVENT = 'nexora:unauthorized'

/** What to do when the server says our login is no longer valid. Shared by axios calls and the streaming chat. */
export function handleUnauthorized(url: string): void {
  if (supportStore.get() && !url.startsWith('/platform')) {
    // The support view ended or ran out: go back to the console. The operator's own login is untouched.
    supportStore.clear()
    window.location.assign('/platform')
    return
  }
  // A 401 on any call except login/signup means the session expired.
  if (!url.startsWith('/auth/login') && !url.startsWith('/auth/signup')) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
  }
}

api.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error?.response?.status === 401) handleUnauthorized(error?.config?.url ?? '')
    return Promise.reject(error)
  },
)

/** Turns an API error into a message that is safe to show to the user. */
export function errorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(error)) {
    if (!error.response) return 'Can’t reach the server. Check your connection and try again.'
    const detail = error.response.data?.detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail) && detail[0]?.msg) {
      const where = Array.isArray(detail[0].loc) ? detail[0].loc[detail[0].loc.length - 1] : null
      return where ? `${where}: ${detail[0].msg}` : String(detail[0].msg)
    }
  }
  // Errors raised by the streaming chat carry a ready-to-show message and the HTTP status.
  if (error instanceof Error && 'status' in error && error.message) return error.message
  return fallback
}

// ---------- health ----------
export interface HealthResponse {
  status: 'ok' | 'degraded'
  service: string
  version: string
  environment: string
  database: 'ok' | 'unavailable'
  timestamp: string
}

export async function fetchHealth(): Promise<HealthResponse> {
  const { data } = await api.get<HealthResponse>('/health')
  return data
}

// ---------- auth ----------
export interface SignupInput {
  email: string
  password: string
  full_name: string
  organization_name: string
}

export const authApi = {
  companies: async () => (await api.get<Company[]>('/auth/companies')).data,
  switchCompany: async (organization_id: string) =>
    (await api.post<{ access_token: string }>('/auth/switch', { organization_id })).data,
  signup: async (body: SignupInput) => (await api.post<{ access_token: string }>('/auth/signup', body)).data,
  /** Either a finished login, or (two-factor on) a request for the code with a short-lived `mfa_token`. */
  login: async (email: string, password: string) =>
    (await api.post<LoginResult>('/auth/login', { email, password })).data,
  loginWithCode: async (mfaToken: string, code: string) =>
    (await api.post<{ access_token: string }>('/auth/login/2fa', { mfa_token: mfaToken, code })).data,
  logout: async () => api.post('/auth/logout'),
  me: async () => (await api.get<User>('/auth/me')).data,
  /** Opens the link from the confirmation email. Works signed in or not. */
  verifyEmail: async (token: string) => (await api.post<{ detail: string }>('/auth/verify-email', { token })).data,
  resendVerification: async () =>
    (await api.post<{ detail: string; dev_verify_link: string | null }>('/auth/resend-verification')).data,
  /** Ends every other session. This device gets a fresh token and stays signed in. */
  signOutOthers: async () => {
    const { data } = await api.post<{ access_token: string }>('/auth/sign-out-others')
    tokenStore.set(data.access_token)
    return data
  },
  team: async () => (await api.get<TeamMember[]>('/team')).data,
}

// ---------- settings & team management ----------
export interface NewMemberInput {
  full_name: string
  email: string
  password: string
  role: Exclude<Role, 'owner'>
  custom_role_id?: string
}

export const accountApi = {
  updateProfile: async (full_name: string) => (await api.patch<User>('/account/profile', { full_name })).data,
  /** Changing the password signs other devices out; this one gets a new token, which must replace the old one. */
  changePassword: async (current_password: string, new_password: string) => {
    const { data } = await api.post<{ access_token: string }>('/account/password', { current_password, new_password })
    tokenStore.set(data.access_token)
    return data
  },
  renameOrganization: async (name: string) => (await api.patch<User>('/account/organization', { name })).data,
  /** Send only what changes. `brand_color: ''` clears the colour. */
  updateOrganization: async (body: { name?: string; brand_color?: string }) =>
    (await api.patch<User>('/account/organization', body)).data,
  uploadLogo: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return (await api.put<User>('/account/organization/logo', form)).data
  },
  removeLogo: async () => (await api.delete<User>('/account/organization/logo')).data,
  logoBlob: async () => (await api.get<Blob>('/account/organization/logo', { responseType: 'blob' })).data,
}

export const teamApi = {
  add: async (body: NewMemberInput) => (await api.post<TeamMember>('/team', body)).data,
  changeRole: async (id: string, choice: RoleChoice) => (await api.patch<TeamMember>(`/team/${id}`, choice)).data,
  remove: async (id: string) => api.delete(`/team/${id}`),
  resetTwoFactor: async (id: string) => api.post(`/team/${id}/reset-2fa`),
  invites: async () => (await api.get<Invite[]>('/team/invites')).data,
  invite: async (email: string, choice: RoleChoice) =>
    (await api.post<InviteCreated>('/team/invites', { email, ...choice })).data,
  revokeInvite: async (id: string) => api.delete(`/team/invites/${id}`),
}

export const rolesApi = {
  overview: async () => (await api.get<RoleOverview>('/roles')).data,
  create: async (body: { name: string; description?: string; permissions: string[]; lead_scope?: LeadScope }) =>
    (await api.post<CustomRole>('/roles', body)).data,
  update: async (id: string, body: { name?: string; description?: string; permissions?: string[]; lead_scope?: LeadScope }) =>
    (await api.patch<CustomRole>(`/roles/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/roles/${id}`),
  /** Which leads the built-in Employee role can see. */
  setEmployeeScope: async (scope: LeadScope) => (await api.put<{ employee_lead_scope: LeadScope }>('/roles/employee-scope', { scope })).data,
}

export const teamsApi = {
  list: async () => (await api.get<Team[]>('/teams')).data,
  create: async (body: { name: string; description?: string; member_ids: string[] }) => (await api.post<Team>('/teams', body)).data,
  update: async (id: string, body: { name?: string; description?: string }) => (await api.patch<Team>(`/teams/${id}`, body)).data,
  setMembers: async (id: string, member_ids: string[]) => (await api.put<Team>(`/teams/${id}/members`, { member_ids })).data,
  remove: async (id: string) => api.delete(`/teams/${id}`),
}

export const rulesApi = {
  list: async () => (await api.get<AssignmentRule[]>('/assignment-rules')).data,
  create: async (body: RuleInput) => (await api.post<AssignmentRule>('/assignment-rules', body)).data,
  update: async (id: string, body: Partial<RuleInput>) => (await api.patch<AssignmentRule>(`/assignment-rules/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/assignment-rules/${id}`),
  reorder: async (ids: string[]) => (await api.post<AssignmentRule[]>('/assignment-rules/reorder', { ids })).data,
  /** Dry run (the default) only counts what would happen. */
  apply: async (dry_run: boolean) => (await api.post<ApplyResult>('/assignment-rules/apply', { dry_run })).data,
}

// Public: used by someone who has an invite link and no account yet.
export const invitesApi = {
  /** For an address that already has an account. Asks for a two-factor code when the account uses one. */
  join: async (token: string, body: { password: string; code?: string }) =>
    (await api.post<LoginResult>(`/invites/${encodeURIComponent(token)}/join`, body)).data,
  info: async (token: string) => (await api.get<InviteInfo>(`/invites/${encodeURIComponent(token)}`)).data,
  accept: async (token: string, body: { full_name: string; password: string }) =>
    (await api.post<{ access_token: string }>(`/invites/${encodeURIComponent(token)}/accept`, body)).data,
}

// ---------- leads ----------
export const leadsApi = {
  list: async (query: LeadQuery) => {
    // Drop empty filters so they aren't sent as ?city=&status=
    const params = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== '' && v !== undefined))
    return (await api.get<LeadList>('/leads', { params })).data
  },
  cities: async () => (await api.get<string[]>('/leads/cities')).data,
  ask: async (id: string, question: string, history: ChatTurn[]) =>
    (await api.post<LeadAnswer>(`/leads/${id}/ask`, { question, history, language: getLang() }, { timeout: 60_000 })).data,
  get: async (id: string) => (await api.get<Lead>(`/leads/${id}`)).data,
  create: async (body: LeadInput) => (await api.post<Lead>('/leads', body)).data,
  update: async (id: string, body: Partial<LeadInput>) => (await api.patch<Lead>(`/leads/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/leads/${id}`),
  activity: async (id: string) => (await api.get<ActivityEvent[]>(`/leads/${id}/activity`)).data,
  bulkDelete: async (ids: string[]) => (await api.post<{ deleted: number }>('/leads/bulk-delete', { ids })).data,
  bulkUpdate: async (ids: string[], changes: { status?: LeadStatus; priority?: LeadPriority }) =>
    (await api.post<{ updated: number }>('/leads/bulk-update', { ids, ...changes })).data,
}

const importForm = (file: File, mapping: Record<string, string | null>) => {
  const form = new FormData()
  form.append('file', file)
  // Nothing chosen yet: send nothing, and the server detects the columns itself.
  if (Object.keys(mapping).length) form.append('mapping', JSON.stringify(mapping))
  return form
}

export const importApi = {
  /** `mapping` empty = let the server guess the columns. */
  preview: async (file: File, mapping: Record<string, string | null>) =>
    (await api.post<ImportPreview>('/leads/import/preview', importForm(file, mapping), { timeout: 60_000 })).data,
  commit: async (file: File, mapping: Record<string, string | null>, onDuplicate: 'skip' | 'import') => {
    const form = importForm(file, mapping)
    form.append('on_duplicate', onDuplicate)
    return (await api.post<ImportResult>('/leads/import', form, { timeout: 120_000 })).data
  },
  template: async () => (await api.get<Blob>('/leads/import/template.csv', { responseType: 'blob' })).data,
}

export const reportsApi = {
  summary: async (months: number) => (await api.get<ReportSummary>('/reports/summary', { params: { months } })).data,
  /** CSV exports need the login header, so they are fetched here and saved by the browser. */
  exportCsv: async (kind: 'leads' | 'sales', months: number) => {
    const res = await api.get<Blob>(`/reports/${kind}.csv`, { params: kind === 'sales' ? { months } : {}, responseType: 'blob' })
    const name = /filename="([^"]+)"/.exec(String(res.headers['content-disposition'] ?? ''))?.[1] ?? `nexora-${kind}.csv`
    return { blob: res.data, name }
  },
}

export const viewsApi = {
  list: async () => (await api.get<SavedView[]>('/views')).data,
  create: async (body: { name: string; filters: ViewFilters; shared: boolean }) =>
    (await api.post<SavedView>('/views', body)).data,
  remove: async (id: string) => api.delete(`/views/${id}`),
}

// ---------- dashboard & analytics ----------
export const templatesApi = {
  meta: async () => (await api.get<TemplateMeta>('/email-templates/meta')).data,
  list: async () => (await api.get<MessageTemplate[]>('/email-templates')).data,
  create: async (body: TemplateInput) => (await api.post<MessageTemplate>('/email-templates', body)).data,
  update: async (id: string, body: TemplateInput) => (await api.put<MessageTemplate>(`/email-templates/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/email-templates/${id}`),
  render: async (id: string, leadId: string) => (await api.post<RenderedTemplate>(`/email-templates/${id}/render`, { lead_id: leadId })).data,
}

export const contactApi = {
  log: async (leadId: string, channel: 'call' | 'whatsapp' | 'email') => api.post(`/leads/${leadId}/contact`, { channel }),
}

export const quotesApi = {
  list: async (params: { lead_id?: string; show?: QuoteFilter } = {}) =>
    (await api.get<{ items: Quote[]; unpaid_total: number }>('/quotes', { params })).data,
  get: async (id: string) => (await api.get<Quote>(`/quotes/${id}`)).data,
  defaults: async () => (await api.get<{ seller_details: string; tax_percent: number }>('/quotes/defaults')).data,
  create: async (leadId: string, body: QuoteInput) => (await api.post<Quote>('/quotes', { ...body, lead_id: leadId })).data,
  update: async (id: string, body: QuoteInput) => (await api.put<Quote>(`/quotes/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/quotes/${id}`),
  send: async (id: string) => (await api.post<Quote>(`/quotes/${id}/send`)).data,
  reopen: async (id: string) => (await api.post<Quote>(`/quotes/${id}/reopen`)).data,
  decline: async (id: string) => (await api.post<Quote>(`/quotes/${id}/decline`)).data,
  accept: async (id: string, record_sale: boolean) => (await api.post<Quote>(`/quotes/${id}/accept`, { record_sale })).data,
  invoice: async (id: string, due_date: string | null) => (await api.post<Quote>(`/quotes/${id}/invoice`, { due_date })).data,
  paid: async (id: string) => (await api.post<Quote>(`/quotes/${id}/paid`)).data,
  undoPaid: async (id: string) => (await api.delete<Quote>(`/quotes/${id}/paid`)).data,
}

export const salesApi = {
  forLead: async (leadId: string) => (await api.get<Sale[]>('/sales', { params: { lead_id: leadId } })).data,
  create: async (body: SaleInput) => (await api.post<Sale>('/sales', body)).data,
  remove: async (id: string) => api.delete(`/sales/${id}`),
}

export const goalsApi = {
  list: async (month?: string) => (await api.get<Goal[]>('/goals', { params: month ? { month } : {} })).data,
  create: async (body: { month: string; metric: GoalMetric; target: number; salesperson_id: string | null }) =>
    (await api.post<Goal>('/goals', body)).data,
  update: async (id: string, target: number) => (await api.patch<Goal>(`/goals/${id}`, { target })).data,
  remove: async (id: string) => api.delete(`/goals/${id}`),
}

export const scoringApi = {
  hotLeads: async (limit = 8) => (await api.get<HotLead[]>('/scoring/hot-leads', { params: { limit } })).data,
  lookup: async (ids: string[]) => (await api.post<Record<string, LeadScore>>('/scoring/lookup', { ids })).data,
  lead: async (id: string) => (await api.get<LeadScore>(`/scoring/leads/${id}`)).data,
}

export const analyticsApi = {
  forecast: async () => (await api.get<Forecast>('/analytics/forecast', { params: { horizon: 3 } })).data,
  dashboard: async () => (await api.get<DashboardOverview>('/dashboard/overview')).data,
  briefingSummary: async () => (await api.post<BriefingSummary>('/dashboard/briefing/summary', { language: getLang() }, { timeout: 60_000 })).data,
  briefing: async () => (await api.get<{ items: BriefingItem[] }>('/dashboard/briefing', { params: { language: getLang() } })).data,
  revenue: async (months: number) => (await api.get<RevenueAnalytics>('/analytics/revenue', { params: { months } })).data,
  leads: async (months: number) => (await api.get<LeadAnalytics>('/analytics/leads', { params: { months } })).data,
  // The AI may run several queries, so allow more time than the default.
  ask: async (question: string) =>
    (await api.post<AnalyticsAnswer>('/analytics/ask', { question, language: getLang() }, { timeout: 120_000 })).data,
}

// ---------- knowledge base ----------
export const documentsApi = {
  list: async () => (await api.get<DocumentItem[]>('/documents')).data,
  upload: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return (await api.post<DocumentItem>('/documents/upload', form)).data
  },
  remove: async (id: string) => api.delete(`/documents/${id}`),
  reindex: async (id: string) => (await api.post<DocumentItem>(`/documents/${id}/reindex`)).data,
  search: async (query: string, topK = 5) =>
    (await api.post<{ query: string; hits: SearchHit[] }>('/documents/search', { query, top_k: topK })).data,
  fromUrl: async (url: string) => (await api.post<DocumentItem>('/documents/from-url', { url })).data,
  ask: async (question: string, documentId?: string) =>
    (await api.post<AskResponse>('/documents/ask', { question, document_id: documentId ?? null })).data,
}

// ---------- AI assistant ----------
export type AgentStreamEvent =
  | { type: 'start'; trace_id: string }
  | { type: 'tool_start'; name: string }
  | { type: 'tool_end'; name: string; status: string; summary: string | null; error: string | null; duration_ms: number | null }
  | { type: 'token'; text: string }
  | { type: 'reset' }
  | { type: 'done' }
  | { type: 'error'; status: number; message: string }

export const agentApi = {
  conversations: async () => (await api.get<ConversationSummary[]>('/agent/conversations')).data,
  conversation: async (id: string) => (await api.get<ConversationDetail>(`/agent/conversations/${id}`)).data,
  remove: async (id: string) => api.delete(`/agent/conversations/${id}`),
  // The agent may call several tools in a row, so allow more time than the default.
  context: async (conversationId: string | null, leadId: string | null) =>
    (await api.get<AgentContext>('/agent/context', { params: { conversation_id: conversationId ?? undefined, lead_id: leadId ?? undefined } })).data,
  trust: async (messageId: string) => (await api.get<TrustReport>(`/agent/messages/${messageId}/trust`)).data,
  addMemory: async (text: string) => (await api.post<AgentMemory>('/agent/memory', { text })).data,
  removeMemory: async (id: string) => api.delete(`/agent/memory/${id}`),
  chat: async (message: string, conversationId: string | null, leadId: string | null = null) =>
    (
      await api.post<ChatResponse>(
        '/agent/chat',
        { message, conversation_id: conversationId, language: getLang(), lead_id: leadId },
        { timeout: 120_000 },
      )
    ).data,
  /**
   * The same as `chat`, but the answer arrives live. fetch is used because axios cannot read a response as it arrives.
   * Resolves with the finished ChatResponse; rejects with an Error (status on `.status`) or an AbortError on Stop.
   */
  chatStream: async (
    message: string,
    conversationId: string | null,
    onEvent: (event: AgentStreamEvent) => void,
    signal?: AbortSignal,
    leadId: string | null = null,
  ): Promise<ChatResponse> => {
    const support = supportStore.get()
    const token = support?.token ?? tokenStore.get()
    const base = (api.defaults.baseURL ?? '').replace(/\/$/, '')
    const res = await fetch(`${base}/agent/chat/stream`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ message, conversation_id: conversationId, language: getLang(), lead_id: leadId }),
    })
    if (res.status === 401) handleUnauthorized('/agent/chat/stream') // same as every other call: back to login
    if (!res.ok || !res.body) {
      let detail = ''
      try {
        const body = await res.json()
        detail = typeof body?.detail === 'string' ? body.detail : ''
      } catch {
        /* not JSON */
      }
      throw Object.assign(new Error(detail || 'The assistant could not answer. Please try again.'), { status: res.status })
    }
    let done: ChatResponse | null = null
    let failure: Error | null = null
    await readEvents(res.body, (event) => {
      const e = event as unknown as AgentStreamEvent
      if (e.type === 'done') done = e as unknown as ChatResponse
      else if (e.type === 'error') failure = Object.assign(new Error(e.message), { status: e.status })
      else onEvent(e)
    })
    if (failure) throw failure
    if (!done) throw new Error('The connection was interrupted before the answer finished. Please try again.')
    return done
  },
}

// ---------- email drafts ----------
export interface DraftInput {
  lead_id: string
  tone: string
  purpose: string
  instructions?: string
}

export const emailsApi = {
  meta: async () => (await api.get<EmailMeta>('/emails/meta')).data,
  list: async (status?: string) =>
    (await api.get<{ items: EmailDraft[]; total: number }>('/emails/drafts', { params: { status, page_size: 50 } })).data,
  // Writing a draft calls the AI model, so allow extra time.
  create: async (input: DraftInput) => (await api.post<EmailDraft>('/emails/drafts', input, { timeout: 90_000 })).data,
  update: async (id: string, input: { subject?: string; body?: string }) =>
    (await api.patch<EmailDraft>(`/emails/drafts/${id}`, input)).data,
  remove: async (id: string) => api.delete(`/emails/drafts/${id}`),
  requestApproval: async (id: string) => (await api.post<ApprovalItem>(`/emails/drafts/${id}/request-approval`)).data,
  fromTemplate: async (leadId: string, templateId: string) =>
    (await api.post<EmailDraft>('/emails/drafts/from-template', { lead_id: leadId, template_id: templateId })).data,
}

// ---------- approvals ----------
export const approvalsApi = {
  list: async (scope: 'pending' | 'history') =>
    (await api.get<{ items: ApprovalItem[]; total: number; pending: number }>('/approvals', { params: { scope, page_size: 50 } })).data,
  approve: async (id: string, note?: string) => (await api.post<ApprovalItem>(`/approvals/${id}/approve`, { note })).data,
  reject: async (id: string, note?: string) => (await api.post<ApprovalItem>(`/approvals/${id}/reject`, { note })).data,
  cancel: async (id: string) => (await api.post<ApprovalItem>(`/approvals/${id}/cancel`)).data,
}

// ---------- workflows ----------
export const workflowsApi = {
  list: async () => (await api.get<Workflow[]>('/workflows')).data,
  create: async (body: WorkflowDefinition) => (await api.post<Workflow>('/workflows', body)).data,
  update: async (id: string, body: Partial<WorkflowDefinition>) => (await api.patch<Workflow>(`/workflows/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/workflows/${id}`),
  // Running drafts emails with the AI, so allow extra time.
  execute: async (id: string, leadId: string) =>
    (await api.post<Execution>(`/workflows/${id}/execute`, { lead_id: leadId }, { timeout: 120_000 })).data,
  executions: async (status?: string) =>
    (await api.get<{ items: Execution[]; total: number }>('/workflows/executions', { params: { status, page_size: 50 } })).data,
  run: async (id: string) => (await api.post<Execution>(`/workflows/executions/${id}/run`, undefined, { timeout: 120_000 })).data,
  retry: async (id: string) => (await api.post<Execution>(`/workflows/executions/${id}/retry`, undefined, { timeout: 120_000 })).data,
  cancel: async (id: string) => (await api.post<Execution>(`/workflows/executions/${id}/cancel`)).data,
  templates: async () => (await api.get<WorkflowTemplate[]>('/workflows/templates')).data,
  useTemplate: async (templateId: string, name?: string) =>
    (await api.post<Workflow>(`/workflows/templates/${templateId}`, { name: name || undefined })).data,
}

// ---------- observability (managers and above) ----------
export const qualityApi = {
  overview: async (days = 30) => (await api.get<QualityOverview>('/ai-quality/overview', { params: { days } })).data,
  feedback: async (conversationId: string) => (await api.get<AnswerFeedbackItem[]>(`/agent/conversations/${conversationId}/feedback`)).data,
  rate: async (messageId: string, rating: FeedbackRating, reason?: string) =>
    (await api.put<AnswerFeedbackItem>(`/agent/messages/${messageId}/feedback`, { rating, reason: reason ?? null })).data,
  clear: async (messageId: string) => api.delete(`/agent/messages/${messageId}/feedback`),
}

export const observabilityApi = {
  stats: async (days = 7) => (await api.get<ObservabilityStats>('/observability/stats', { params: { days } })).data,
  runs: async (status?: string) =>
    (await api.get<{ items: RunSummary[]; total: number }>('/agent/runs', { params: { status, limit: 50 } })).data,
  trace: async (id: string) => (await api.get<Trace>(`/agent/runs/${id}/trace`)).data,
  activity: async (action?: string) =>
    (await api.get<{ items: ActivityItem[]; total: number }>('/activity', { params: { action: action || undefined, limit: 50 } })).data,
}

// ---------- notifications ----------
export const notificationsApi = {
  list: async () => (await api.get<{ items: AppNotification[]; unread: number }>('/notifications', { params: { limit: 20 } })).data,
  read: async (id: string) => (await api.post<AppNotification>(`/notifications/${id}/read`)).data,
  readAll: async () => (await api.post<{ marked: number }>('/notifications/read-all')).data,
}

// ---------- lead notes ----------
export const notesApi = {
  list: async (leadId: string) => (await api.get<LeadNote[]>(`/leads/${leadId}/notes`)).data,
  add: async (leadId: string, body: string, mentions: string[]) =>
    (await api.post<LeadNote>(`/leads/${leadId}/notes`, { body, mentions })).data,
  update: async (leadId: string, id: string, changes: { body?: string; mentions?: string[]; pinned?: boolean }) =>
    (await api.patch<LeadNote>(`/leads/${leadId}/notes/${id}`, changes)).data,
  remove: async (leadId: string, id: string) => api.delete(`/leads/${leadId}/notes/${id}`),
}

// ---------- tasks ----------
export const tasksApi = {
  list: async (params: { scope?: 'mine' | 'all'; state?: 'open' | 'done' | 'all'; lead_id?: string }) =>
    (await api.get<TaskList>('/tasks', { params })).data,
  summary: async () => (await api.get<TaskSummary>('/tasks/summary')).data,
  create: async (body: NewTask) => (await api.post<Task>('/tasks', body)).data,
  update: async (id: string, body: Partial<Pick<Task, 'title' | 'notes' | 'due_at' | 'assigned_to' | 'status'>>) =>
    (await api.patch<Task>(`/tasks/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/tasks/${id}`),
}

// ---------- data quality ----------
export const dataQualityApi = {
  summary: async () => (await api.get<QualitySummary>('/data-quality/summary')).data,
  issues: async (kind: string) => (await api.get<{ items: IssueLead[]; total: number }>('/data-quality/issues', { params: { kind, limit: 100 } })).data,
  duplicates: async () => (await api.get<{ items: DupGroup[]; total: number }>('/data-quality/duplicates', { params: { limit: 50 } })).data,
  preview: async (keep_id: string, merge_ids: string[]) => (await api.post<MergePreview>('/data-quality/merge/preview', { keep_id, merge_ids })).data,
  merge: async (keep_id: string, merge_ids: string[]) =>
    (await api.post<{ keep_id: string; merged: number; moved: Record<string, number> }>('/data-quality/merge', { keep_id, merge_ids })).data,
}

// ---------- pinned charts ----------
export const pinnedApi = {
  list: async () => (await api.get<{ items: PinnedChart[] }>('/pinned-charts')).data.items,
  pin: async (body: { title: string; query: Record<string, unknown>; shared: boolean }) =>
    (await api.post<PinnedChart>('/pinned-charts', body)).data,
  update: async (id: string, body: { title?: string; shared?: boolean }) => (await api.patch<PinnedChart>(`/pinned-charts/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/pinned-charts/${id}`),
}

// ---------- meetings ----------
export const meetingsApi = {
  list: async (params: { scope?: 'mine' | 'all'; state?: 'upcoming' | 'past' | 'all'; lead_id?: string }) =>
    (await api.get<MeetingList>('/meetings', { params })).data,
  create: async (body: NewMeeting) => (await api.post<Meeting>('/meetings', body)).data,
  update: async (id: string, body: Partial<Pick<Meeting, 'title' | 'starts_at' | 'duration_minutes' | 'location' | 'agenda' | 'status'>>) =>
    (await api.patch<Meeting>(`/meetings/${id}`, body)).data,
  remove: async (id: string) => api.delete(`/meetings/${id}`),
  /** The calendar file needs the login header, so it is fetched here and saved by the browser. */
  calendar: async (id: string) => (await api.get<Blob>(`/meetings/${id}/calendar.ics`, { responseType: 'blob' })).data,
  draftNotes: async (id: string, transcript: string) =>
    (await api.post<MeetingNotesDraft>(`/meetings/${id}/notes/draft`, { transcript })).data,
  applyNotes: async (id: string, body: ApprovedNotes) => (await api.post<Meeting>(`/meetings/${id}/notes/apply`, body)).data,
}

// ---------- lead forms ----------
export const leadFormsApi = {
  list: async () => (await api.get<LeadForm[]>('/lead-forms')).data,
  create: async (body: LeadFormInput) => (await api.post<LeadForm>('/lead-forms', body)).data,
  update: async (id: string, body: Partial<LeadFormInput>) => (await api.patch<LeadForm>(`/lead-forms/${id}`, body)).data,
  rotate: async (id: string) => (await api.post<LeadForm>(`/lead-forms/${id}/rotate`)).data,
  remove: async (id: string) => api.delete(`/lead-forms/${id}`),
}

/** The public form page is for visitors who are not signed in: its own client, so it never sends a login
 *  token and a 401 can never log anybody out. */
const publicClient = axios.create({ baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1', timeout: 30_000 })
export const publicFormsApi = {
  get: async (slug: string) => (await publicClient.get<PublicFormInfo>(`/public/forms/${encodeURIComponent(slug)}`)).data,
  submit: async (slug: string, body: PublicSubmission) =>
    (await publicClient.post<{ ok: boolean; message: string }>(`/public/forms/${encodeURIComponent(slug)}/submit`, body)).data,
}

/** The link people share and the snippet they paste into a website. */
export const formLink = (slug: string) => `${window.location.origin}/f/${slug}`
export const formEmbed = (slug: string) =>
  `<iframe src="${formLink(slug)}" title="Contact form" width="100%" height="560" style="border:0;max-width:480px"></iframe>`

// ---------- two-factor login and audit export ----------
export const twoFactorApi = {
  status: async () => (await api.get<TwoFactorStatus>('/auth/2fa/status')).data,
  setup: async (password: string) => (await api.post<TwoFactorSetup>('/auth/2fa/setup', { password })).data,
  enable: async (code: string) => (await api.post<{ backup_codes: string[] }>('/auth/2fa/enable', { code })).data.backup_codes,
  disable: async (password: string, code: string) => api.post('/auth/2fa/disable', { password, code }),
  newBackupCodes: async (password: string, code: string) =>
    (await api.post<{ backup_codes: string[] }>('/auth/2fa/backup-codes', { password, code })).data.backup_codes,
}

export const auditApi = {
  /** The CSV needs the login header, so it is fetched here and saved by the browser. */
  exportCsv: async (params: { since?: string; until?: string; action?: string }) => {
    const res = await api.get<Blob>('/activity/export.csv', { params, responseType: 'blob' })
    const name = /filename="([^"]+)"/.exec(String(res.headers['content-disposition'] ?? ''))?.[1] ?? 'nexora-audit.csv'
    return { blob: res.data, name, truncated: res.headers['x-export-truncated'] === 'true' }
  },
}

// ---------- platform console (operators only; the server refuses everyone else) ----------
export const platformApi = {
  overview: async () => (await api.get<PlatformOverview>('/platform/overview')).data,
  companies: async (p: { q?: string; status?: string; plan?: string; page?: number; page_size?: number }) =>
    (await api.get<CompanyList>('/platform/companies', { params: p })).data,
  company: async (id: string) => (await api.get<CompanyDetail>(`/platform/companies/${id}`)).data,
  changePlan: async (id: string, body: PlanChange) => (await api.patch<CompanyDetail>(`/platform/companies/${id}/plan`, body)).data,
  suspend: async (id: string, reason: string) => (await api.post<CompanyDetail>(`/platform/companies/${id}/suspend`, { reason })).data,
  unsuspend: async (id: string) => (await api.post<CompanyDetail>(`/platform/companies/${id}/unsuspend`)).data,
  startView: async (id: string, reason: string) => (await api.post<ViewSession>(`/platform/companies/${id}/view-sessions`, { reason })).data,
  endView: async (sessionId: string) => api.post(`/platform/view-sessions/${sessionId}/end`),
  audit: async (p: { company_id?: string; action?: string; include_requests?: boolean; limit?: number }) =>
    (await api.get<AuditList>('/platform/audit', { params: p })).data,
}

export const planApi = {
  usage: async () => (await api.get<PlanUsage>('/account/plan')).data,
  supportAccess: async () => (await api.get<SupportAccessEntry[]>('/account/support-access')).data,
}

export const customFieldsApi = {
  list: async () => (await api.get<CustomField[]>('/custom-fields')).data,
  create: async (body: { label: string; field_type: CustomFieldType; options?: string[] }) =>
    (await api.post<CustomField>('/custom-fields', body)).data,
  update: async (id: string, body: { label?: string; options?: string[] }) =>
    (await api.patch<CustomField>(`/custom-fields/${id}`, body)).data,
  reorder: async (ids: string[]) => (await api.put<CustomField[]>('/custom-fields/order', { ids })).data,
  remove: async (id: string) => api.delete(`/custom-fields/${id}`),
}