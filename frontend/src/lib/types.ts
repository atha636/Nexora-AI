export type Role = 'owner' | 'admin' | 'manager' | 'employee'
/** Which leads a person can see: every lead, their team's, or only their own. */
export type LeadScope = 'all' | 'team' | 'own'
export const LEAD_SCOPES: { value: LeadScope; label: string; hint: string }[] = [
  { value: 'all', label: 'All leads', hint: 'Every lead in the company.' },
  { value: 'team', label: 'My team\'s leads', hint: 'Leads assigned to them, plus leads filed under a team they are on.' },
  { value: 'own', label: 'Only my leads', hint: 'Only leads assigned to them.' },
]
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'won' | 'lost'
export type LeadPriority = 'low' | 'medium' | 'high'

export const LEAD_STATUSES: LeadStatus[] = ['new', 'contacted', 'qualified', 'won', 'lost']
export const LEAD_PRIORITIES: LeadPriority[] = ['low', 'medium', 'high']

export const ROLE_RANK: Record<Role, number> = { employee: 0, manager: 1, admin: 2, owner: 3 }

export interface User {
  id: string
  email: string
  full_name: string
  role: Role
  /** "Manager", or the name of the person's custom role. */
  role_label: string
  /** Everything this person may do. The screens show or hide things from this; the server enforces it. */
  permissions: string[]
  /** Which leads this person can see. The server enforces it; the screens only explain it. */
  lead_scope: LeadScope
  organization: Organization
  /** Platform operators (set from the command line only) get the console. The server decides; this only shows the link. */
  is_platform_admin: boolean
  email_verified?: boolean
  /** False when this server can't deliver the confirmation email, so there's nothing to ask for. */
  email_verification_available?: boolean
  /** Present only while a platform operator is looking at this company read-only. */
  support: SupportInfo | null
}

export interface SupportInfo {
  session_id: string
  expires_at: string
  reason: string
  operator_name: string
}

export interface Organization {
  id: string
  name: string
  brand_color: string | null
  /** Set when the company has a logo; changes whenever the logo does (used to refresh the cached image). */
  logo_version: number | null
  status: 'active' | 'suspended'
}

export interface Invite {
  id: string
  email: string
  role: Role
  role_label: string
  custom_role_id: string | null
  expires_at: string
  created_at: string
}

export interface InviteCreated extends Invite {
  /** Shown once, when the invite is created. */
  link: string
}

export interface InviteInfo {
  organization_name: string
  email: string
  role: Role
  role_label: string
  /** This address already has an account: join with its password instead of creating one. */
  existing_account?: boolean
}

export interface Company {
  id: string
  name: string
  role_label: string
  status: string
  current: boolean
}

export interface TeamMember {
  id: string
  email: string
  full_name: string
  role: Role
  role_label: string
  custom_role_id: string | null
}

export interface Lead {
  id: string
  name: string
  email: string | null
  phone: string | null
  company: string | null
  city: string | null
  source: string | null
  status: LeadStatus
  priority: LeadPriority
  assigned_to: string | null
  team_id?: string | null
  /** Values for the company's own fields, keyed by field key. */
  custom_data?: Record<string, CustomValue>
  last_contacted_at: string | null
  created_at: string
  updated_at: string
}

export interface LeadList {
  items: Lead[]
  total: number
  page: number
  page_size: number
}

export interface LeadInput {
  name: string
  email: string | null
  phone: string | null
  company: string | null
  city: string | null
  source: string | null
  status: LeadStatus
  priority: LeadPriority
  assigned_to: string | null
  team_id?: string | null
  /** Send a key as null to clear it. */
  custom_data?: Record<string, CustomValue | null>
  last_contacted_at: string | null
}

export interface LeadQuery {
  q?: string
  city?: string
  priority?: LeadPriority | ''
  status?: LeadStatus | ''
  stale_days?: number
  assigned?: 'me' | 'none'
  team_id?: string
  created_days?: number
  sort: string
  order: 'asc' | 'desc'
  page: number
  page_size: number
}

/** The filters a saved view remembers (the server accepts only these keys). */
export interface ViewFilters {
  q?: string
  city?: string
  priority?: LeadPriority
  status?: LeadStatus
  stale_days?: number
  assigned?: 'me' | 'none'
  created_days?: number
  sort?: string
  order?: 'asc' | 'desc'
}

export interface SavedView {
  id: string
  name: string
  filters: ViewFilters
  shared: boolean
  mine: boolean
  created_at: string
}

export interface ActivityEvent {
  id: string
  action: string
  details: Record<string, unknown> | null
  actor_name: string | null
  created_at: string
}

// ---------- analytics ----------
export interface Kpis {
  total_leads: number
  won_leads: number
  total_revenue: number
  conversion_rate: number
  active_workflows: number
  pending_approvals: number
  documents_indexed: number
}
export interface MonthRevenue {
  month: string
  revenue: number
  deals: number
}
export interface MonthLeads {
  month: string
  created: number
  won: number
  conversion_rate: number
}
export interface LabelCount {
  label: string
  count: number
}
export interface LabelRevenue {
  label: string
  revenue: number
  deals: number
}
export interface SalesPerson {
  id: string | null
  name: string
  revenue: number
  deals: number
  leads_assigned: number
  leads_won: number
  conversion_rate: number
}
export interface ActivityItem {
  id: string
  action: string
  entity_type: string
  summary: string
  actor_name: string | null
  created_at: string
}
export interface DashboardOverview {
  kpis: Kpis
  monthly_revenue: MonthRevenue[]
  lead_acquisition: MonthLeads[]
  leads_by_city: LabelCount[]
  sales_performance: SalesPerson[]
  recent_activity: ActivityItem[]
}
export interface RevenueAnalytics {
  months: number
  total: number
  monthly: MonthRevenue[]
  by_city: LabelRevenue[]
  by_salesperson: SalesPerson[]
}
export interface LeadAnalytics {
  months: number
  acquisition: MonthLeads[]
  by_status: LabelCount[]
  by_source: LabelCount[]
  by_city: LabelCount[]
}

// ---------- knowledge base ----------
export type DocumentStatus = 'pending' | 'processing' | 'ready' | 'failed'

export interface DocumentItem {
  id: string
  filename: string
  file_type: 'pdf' | 'docx' | 'txt'
  file_size: number
  status: DocumentStatus
  error_message: string | null
  page_count: number | null
  chunk_count: number
  ocr_pages: number
  source_url: string | null
  created_at: string
  updated_at: string
}

export interface SearchHit {
  chunk_id: string
  document_id: string
  filename: string
  page_number: number | null
  chunk_index: number
  content: string
  score: number
}

export interface Citation {
  number: number
  chunk_id: string
  document_id: string
  filename: string
  page_number: number | null
  chunk_index: number
  snippet: string
  score: number
}

export interface AskResponse {
  answer: string
  found: boolean
  reason: 'no_sources' | 'insufficient' | 'ungrounded' | null
  citations: Citation[]
  sources_considered: number
  model: string | null
  latency_ms: number
  prompt_tokens: number | null
  completion_tokens: number | null
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
export const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt']

// ---------- AI assistant ----------
export interface ChatLead {
  id: string
  name: string
  company: string | null
  city: string | null
  email: string | null
  status: LeadStatus
  priority: LeadPriority
  last_contacted_at: string | null
}

export interface ToolStep {
  name: string
  status: 'ok' | 'error' | 'blocked'
  duration_ms: number
  summary: string | null
  error: string | null
}

export interface SourceItem {
  number: number
  chunk_id: string
  document_id: string
  filename: string
  page_number: number | null
  chunk_index: number
  snippet: string
  score: number
  cited: boolean
}

export interface SalesSummaryData {
  currency: string
  months: number
  total_revenue: number
  total_deals: number
  average_deal: number
  best_month: MonthRevenue | null
  monthly: MonthRevenue[]
  top_cities: LabelRevenue[]
  top_salespeople: { name: string; revenue: number; deals: number; conversion_rate: number }[]
}

export interface LeadAnalyticsData {
  months: number
  leads_created_in_period: number
  of_which_won_today: number
  conversion_rate_percent: number
  monthly: MonthLeads[]
  all_leads_by_status: LabelCount[]
  all_leads_by_source: LabelCount[]
  all_leads_by_city: LabelCount[]
}

export interface AnalyticsRow {
  label: string
  value: number
  previous?: number
  change?: number
  change_pct?: number | null
  contribution_pct?: number
}

export interface AnalyticsResult {
  metric: string
  metric_label: string
  unit: 'currency' | 'count' | 'percent'
  group_by: string | null
  group_label: string | null
  period: { label: string; start: string | null; end: string | null }
  previous_period: { label: string; start: string | null; end: string | null } | null
  filters: Record<string, string>
  total: number
  previous_total: number | null
  rows: AnalyticsRow[]
  total_groups: number
  truncated: boolean
  notes: string[]
  chart: { type: 'bar' | 'line'; x_key: string; y_key: string } | null
  /** What was asked, so the chart can be pinned and re-run later. Older saved answers don't have it. */
  query?: Record<string, unknown>
}

export interface AnalyticsAnswer {
  answer: string
  results: AnalyticsResult[]
  run_id: string
  trace_id: string
  duration_ms: number | null
  tools: { name: string; status: string; summary: string; error: string | null; duration_ms: number }[]
}

// ---------- email drafts and approvals ----------
export interface EmailDraft {
  id: string
  lead_id: string | null
  lead_name: string | null
  to_email: string | null
  subject: string
  body: string
  tone: string
  purpose: string
  status: 'draft' | 'pending_approval' | 'sent' | 'failed' | 'discarded'
  ai_generated: boolean
  approval_id: string | null
  sent_at: string | null
  created_at: string
  updated_at: string
}

export interface EmailMeta {
  tones: string[]
  purposes: string[]
  provider: string
  simulated: boolean
}

export interface ApprovalItem {
  id: string
  action_type: string
  entity_id: string | null
  title: string
  payload: { to?: string; subject?: string; body?: string; lead_name?: string; lead_id?: string }
  status: 'pending' | 'approved' | 'rejected' | 'executed' | 'failed' | 'cancelled'
  requested_by_name: string | null
  requested_via: string
  decided_by_name: string | null
  decided_at: string | null
  decision_note: string | null
  executed_at: string | null
  result: { provider?: string; simulated?: boolean } | null
  error_message: string | null
  created_at: string
  can_decide: boolean
  can_cancel: boolean
}

// ---------- workflows ----------
export type WorkflowCondition = {
  field: 'priority' | 'status' | 'city' | 'source' | 'days_since_contact' | 'has_email'
  op: 'eq' | 'neq' | 'gte' | 'lte'
  value: string | number | boolean
}
export type WorkflowAction =
  | { type: 'draft_email'; tone: string; purpose: string; instructions?: string }
  | { type: 'request_approval' }
  | { type: 'update_lead'; status?: LeadStatus; priority?: LeadPriority }

export interface WorkflowDefinition {
  name: string
  description: string | null
  trigger_type: 'manual' | 'lead_created'
  conditions: WorkflowCondition[]
  actions: WorkflowAction[]
  is_active: boolean
}
export interface WorkflowTemplate {
  id: string
  category: string
  name: string
  summary: string
  trigger_type: 'manual' | 'lead_created'
  conditions: WorkflowCondition[]
  actions: WorkflowAction[]
}
export interface Workflow extends WorkflowDefinition {
  id: string
  created_by_name: string | null
  created_at: string
  updated_at: string
  run_count: number
  last_run: { id: string; status: string; lead_name: string | null; created_at: string } | null
}
export interface ExecutionStep {
  index: number
  type: string
  status: 'ok' | 'error' | 'waiting'
  summary: string
  error: string | null
  duration_ms: number
  attempts: number
  at: string
}
export interface Execution {
  id: string
  workflow_id: string | null
  workflow_name: string
  lead_id: string | null
  lead_name: string | null
  trigger_source: string
  status: 'queued' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'cancelled' | 'skipped'
  cursor: number
  total_steps: number
  attempts: number
  definition: { conditions: WorkflowCondition[]; actions: WorkflowAction[] }
  steps: ExecutionStep[]
  context: { approval_id?: string; draft_id?: string }
  error_message: string | null
  trace_id: string
  started_at: string | null
  finished_at: string | null
  created_at: string
  created_by_name: string | null
}
export interface BriefingItem {
  key: string
  title: string
  value: string
  detail: string
  tone: 'good' | 'warn' | 'neutral'
  href: string
}

export interface ReportSummary {
  organization: string
  months: number
  period_start: string
  period_end: string
  generated_at: string
  period: { new_leads: number; won_of_new: number; conversion_rate: number; revenue: number; deals: number; average_deal: number }
  tasks: { open: number; overdue: number; completed_in_period: number }
  monthly_revenue: MonthRevenue[]
  acquisition: MonthLeads[]
  revenue_by_city: LabelRevenue[]
  by_salesperson: SalesPerson[]
  leads_by_status: LabelCount[]
  leads_by_source: LabelCount[]
  leads_by_city: LabelCount[]
}

export interface BriefingSummary {
  summary: string
  ai: boolean // false = the plain, no-AI summary was used
}

export interface LeadAnswer {
  answer: string
  model: string
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export type Block =
  | {
      type: 'workflow_status'
      tool: string
      data: { workflows: { id: string; name: string; trigger: string; active: boolean; steps: string[]; recent_runs: { id: string; status: string; lead: string | null; error: string | null }[] }[] }
    }
  | {
      type: 'email_drafts'
      tool: string
      data: { drafts: Pick<EmailDraft, 'id' | 'lead_name' | 'to_email' | 'subject' | 'body' | 'status'>[]; skipped: { reason: string; lead_name?: string }[] }
    }
  | {
      type: 'approval_requests'
      tool: string
      data: { approvals: { id: string; title: string; status: string; to: string; subject: string }[]; skipped: { reason: string }[] }
    }
  | { type: 'analytics_result'; tool: string; data: AnalyticsResult }
  | { type: 'activity'; tools: ToolStep[] }
  | {
      type: 'leads'
      tool: string
      data: { total_matching: number; returned: number; filters: Record<string, string | number>; leads: ChatLead[] }
    }
  | {
      type: 'lead_saved'
      tool: string
      data: { created?: boolean; updated?: boolean; changed?: Record<string, [unknown, unknown]>; lead: ChatLead }
    }
  | { type: 'sales_summary'; tool: string; data: SalesSummaryData }
  | { type: 'lead_analytics'; tool: string; data: LeadAnalyticsData }
  | { type: 'sources'; sources: SourceItem[] }

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  blocks: Block[] | null
  run_id: string | null
  created_at: string
}

export interface ConversationSummary {
  id: string
  title: string
  created_at: string
  updated_at: string
}

export interface ConversationDetail extends ConversationSummary {
  messages: ChatMessage[]
}

export interface ChatResponse {
  conversation: ConversationSummary
  user_message: ChatMessage
  assistant_message: ChatMessage
  run_id: string
  trace_id: string
  usage: {
    steps: number
    tool_calls: number
    prompt_tokens: number | null
    completion_tokens: number | null
    duration_ms: number | null
  }
}


// ---------- observability ----------
export interface RunSummary {
  id: string
  trace_id: string
  status: 'running' | 'completed' | 'failed'
  model: string
  user_name: string | null
  steps: number
  tool_call_count: number
  total_tokens: number | null
  error_message: string | null
  started_at: string
  duration_ms: number | null
}

export interface TraceStep {
  sequence: number
  tool_name: string
  status: 'ok' | 'error' | 'blocked'
  arguments: Record<string, unknown> | string | null
  summary: string | null
  error_message: string | null
  duration_ms: number
  offset_ms: number
}

export interface Trace {
  run: RunSummary
  prompt_tokens: number | null
  completion_tokens: number | null
  finished_at: string | null
  timeline: TraceStep[]
}

export interface ObservabilityStats {
  days: number
  runs: number
  failed: number
  failure_rate: number
  avg_duration_ms: number | null
  p95_duration_ms: number | null
  total_tokens: number
  tool_calls: number
  tool_errors: number
  blocked_tool_calls: number
  by_tool: { tool: string; calls: number; errors: number; blocked: number; avg_ms: number }[]
}

export interface ActivityItem {
  id: string
  action: string
  entity_type: string
  entity_id: string | null
  actor_name: string | null
  created_at: string
  details: Record<string, unknown> | null
}

// ---------- notifications ----------
export interface AppNotification {
  id: string
  kind: string
  title: string
  body: string | null
  link: string | null
  read_at: string | null
  created_at: string
}

// ---------- tasks ----------
export interface Task {
  id: string
  title: string
  notes: string | null
  status: 'open' | 'done'
  due_at: string | null
  overdue: boolean
  completed_at: string | null
  lead_id: string | null
  lead_name: string | null
  assigned_to: string | null
  assigned_name: string | null
  created_by: string | null
  created_at: string
}
export interface TaskList {
  items: Task[]
  total: number
}
export interface TaskSummary {
  open: number
  overdue: number
  due_soon: number
}
export interface NewTask {
  title: string
  due_at?: string | null
  lead_id?: string | null
  assigned_to?: string | null
  notes?: string | null
}

// ---- Lead import ----
export interface ImportRow {
  row: number
  status: 'ok' | 'error' | 'duplicate'
  message: string
  values: Record<string, string | null>
}
export interface ImportPreview {
  filename: string
  headers: string[]
  mapping: Record<string, string | null>
  total_rows: number
  ok: number
  errors: number
  duplicates: number
  rows: ImportRow[]
  problems: ImportRow[]
  can_import: boolean
  note: string
}
export interface ImportResult {
  created: number
  skipped_duplicates: number
  failed: number
  problems: ImportRow[]
}

// ---- Lead notes ----
export interface LeadNote {
  id: string
  lead_id: string
  body: string
  author_id: string | null
  author_name: string | null
  mentions: { id: string; name: string }[]
  pinned: boolean
  can_edit: boolean
  can_delete: boolean
  created_at: string
  edited_at: string | null
}

// ---- Lead scoring and forecast ----
export type ScoreBand = 'hot' | 'warm' | 'cold' | 'closed'
export interface NextAction {
  kind: 'email' | 'call' | 'task' | 'reach' | 'decide' | 'none'
  title: string
  detail: string
  urgency: 'high' | 'normal' | 'low'
}
export interface LeadScore {
  lead_id: string
  score: number
  band: ScoreBand
  reasons: { label: string; points: number }[]
  next_action?: NextAction | null
}
export interface HotLead extends LeadScore {
  name: string
  company: string | null
  city: string | null
  status: LeadStatus
  priority: LeadPriority
}
export interface ForecastPoint {
  month: string
  revenue: number | null
  forecast: number | null
  low: number | null
  high: number | null
  partial: boolean
}
export interface Forecast {
  points: ForecastPoint[]
  enough_data: boolean
  confidence: 'low' | 'medium' | 'high'
  trend_pct: number | null
  next_month: number | null
  method: string
  note: string
  pipeline: {
    open_leads: number
    win_rate_pct: number
    win_rate_basis: string
    avg_deal: number
    expected_deals: number
    expected_revenue: number
  }
}

// ---- Sales goals ----
export type GoalMetric = 'revenue' | 'deals'
export type GoalStatus = 'achieved' | 'on_track' | 'behind' | 'missed' | 'upcoming'
export interface Goal {
  id: string
  month: string
  metric: GoalMetric
  target: number
  salesperson_id: string | null
  salesperson_name: string | null
  actual: number
  pct: number
  remaining: number
  status: GoalStatus
  expected_by_now: number | null
  projected: number | null
  days_left: number | null
  can_edit: boolean
}

// ---- Message templates ----
export type TemplateKind = 'email' | 'whatsapp'
export interface MessageTemplate {
  id: string
  name: string
  kind: TemplateKind
  subject: string
  body: string
  created_by: string | null
  author_name: string | null
  can_edit: boolean
  created_at: string
  updated_at: string
}
export interface TemplateInput {
  name: string
  kind: TemplateKind
  subject: string
  body: string
}
export interface TemplateMeta {
  placeholders: Record<string, string>
  whatsapp_max: number
}
export interface RenderedTemplate {
  subject: string
  body: string
  to_email: string | null
  phone: string | null
  missing: string[]
}

export type FeedbackRating = 'up' | 'down'
export interface AnswerFeedbackItem {
  message_id: string
  rating: FeedbackRating
  reason: string | null
}
export interface QualityOverview {
  days: number
  runs: number
  success_rate: number | null
  p50_ms: number | null
  p95_ms: number | null
  avg_tool_calls: number | null
  avg_tokens: number | null
  up: number
  down: number
  satisfaction: number | null
  feedback_coverage: number | null
  daily: { day: string; runs: number; failed: number; up: number; down: number }[]
  tools: { tool: string; calls: number; errors: number; blocked: number; reliability: number; avg_ms: number }[]
  failure_reasons: { reason: string; count: number }[]
  needs_attention: { feedback_id: string; trace_id: string | null; user_name: string | null; reason: string | null; created_at: string }[]
}

// ---------- public lead forms ----------
export interface LeadForm {
  id: string
  name: string
  slug: string
  title: string
  description: string | null
  success_message: string
  ask_phone: boolean
  ask_company: boolean
  ask_city: boolean
  ask_message: boolean
  default_priority: 'low' | 'medium' | 'high'
  assigned_to: string | null
  is_active: boolean
  created_at: string
  leads_total: number
  leads_today: number
}

export interface LeadFormInput {
  name: string
  title: string
  description?: string | null
  success_message?: string
  ask_phone?: boolean
  ask_company?: boolean
  ask_city?: boolean
  ask_message?: boolean
  default_priority?: 'low' | 'medium' | 'high'
  assigned_to?: string | null
  is_active?: boolean
}

export interface PublicFormInfo {
  title: string
  description: string | null
  organization_name: string
  ask_phone: boolean
  ask_company: boolean
  ask_city: boolean
  ask_message: boolean
  token: string
}

export interface PublicSubmission {
  name: string
  email?: string
  phone?: string
  company?: string
  city?: string
  message?: string
  website?: string
  token: string
}

// ---------- two-factor login ----------
export type LoginResult = { access_token: string | null; mfa_required: boolean; mfa_token: string | null }
export interface TwoFactorStatus {
  enabled: boolean
  backup_codes_left: number
}
export interface TwoFactorSetup {
  secret: string
  otpauth_uri: string
}
// ---------- roles & permissions ----------
export interface PermissionInfo {
  key: string
  label: string
  description: string
  group: string
  /** Powerful: only the owner can give it to a custom role. */
  sensitive: boolean
}

export interface BuiltinRoleInfo {
  key: Role
  label: string
  summary: string
  permissions: string[]
  members: number
}

export interface CustomRole {
  id: string
  name: string
  description: string | null
  permissions: string[]
  lead_scope: LeadScope
  members: number
  created_at: string
}

export interface RoleOverview {
  builtin: BuiltinRoleInfo[]
  custom: CustomRole[]
  catalog: PermissionInfo[]
  you_can_grant_sensitive: boolean
  /** What the built-in Employee role can see. */
  employee_lead_scope: LeadScope
  /** A role can't be given a wider view than yours. */
  your_lead_scope: LeadScope
}

/** What a person is given: a built-in role, or one of the company's custom roles. */
export type RoleChoice = { role: Exclude<Role, 'owner'> } | { custom_role_id: string }

// ---------- teams & auto-assignment ----------
export interface TeamMemberRef {
  id: string
  full_name: string
}

export interface Team {
  id: string
  name: string
  description: string | null
  members: TeamMemberRef[]
  lead_count: number
  created_at: string
}

export type RuleMode = 'team' | 'balanced'

export interface AssignmentRule {
  id: string
  name: string
  position: number
  is_active: boolean
  city: string | null
  source: string | null
  priority: LeadPriority | null
  team_id: string
  team_name: string
  mode: RuleMode
}

export interface RuleInput {
  name: string
  city?: string | null
  source?: string | null
  priority?: LeadPriority | null
  team_id: string
  mode: RuleMode
  is_active?: boolean
}

export interface ApplyResult {
  dry_run: boolean
  checked: number
  matched: number
  unmatched: number
  by_rule: { rule_id: string; name: string; count: number }[]
}


// ---------- platform console ----------
export type PlanName = 'free' | 'pro' | 'enterprise'
export type LimitKey = 'members' | 'leads' | 'documents'
export interface LimitInfo {
  used: number
  /** null = no limit */
  limit: number | null
  overridden: boolean
}
export interface PlanUsage {
  plan: PlanName
  plan_label: string
  usage: Record<LimitKey, LimitInfo>
}
export interface OwnerRef {
  id: string
  full_name: string
  email: string
}
export interface CompanyRow {
  id: string
  name: string
  status: 'active' | 'suspended'
  plan: PlanName
  created_at: string
  owner: OwnerRef | null
  members: number
  leads: number
  documents: number
  last_activity: string | null
}
export interface CompanyList {
  items: CompanyRow[]
  total: number
  page: number
  page_size: number
}
export interface AuditEntry {
  id: string
  created_at: string
  actor_email: string
  action: string
  organization_id: string | null
  organization_name: string | null
  details: Record<string, unknown> | null
}
export interface AuditList {
  items: AuditEntry[]
  total: number
}
export interface CompanyDetail {
  id: string
  name: string
  status: 'active' | 'suspended'
  suspended_at: string | null
  suspended_reason: string | null
  plan: PlanName
  plan_label: string
  created_at: string
  owners: OwnerRef[]
  usage: Record<LimitKey, LimitInfo>
  last_activity: string | null
  recent_audit: AuditEntry[]
}
export interface PlanChange {
  plan?: PlanName
  member_limit?: number | null
  lead_limit?: number | null
  document_limit?: number | null
}
export interface ViewSession {
  session_id: string
  token: string
  expires_at: string
  organization_id: string
  organization_name: string
}
export interface PlatformOverview {
  companies: number
  active: number
  suspended: number
  new_last_30_days: number
  members: number
  leads: number
  by_plan: Record<string, number>
  open_support_sessions: number
}
export interface SupportAccessEntry {
  id: string
  admin_name: string
  reason: string
  started_at: string
  expires_at: string
  ended_at: string | null
}

// ---------- custom lead fields ----------
export type CustomValue = string | number | boolean
export const FIELD_TYPES = ['text', 'number', 'date', 'select', 'checkbox'] as const
export type CustomFieldType = (typeof FIELD_TYPES)[number]
export interface CustomField {
  id: string
  key: string
  label: string
  field_type: CustomFieldType
  options: string[] | null
  position: number
}

export interface AgentMemory {
  id: string
  text: string
}
export interface AgentContext {
  profile: { label: string; value: string }[]
  snapshot: { label: string; value: string }[]
  memories: AgentMemory[]
  focus: { id: string; name: string; company: string | null; city: string | null; status: string; priority: string; last_contacted: string } | null
  earlier_messages_summarised: boolean
  max_memories: number
}

export interface TrustReport {
  level: 'high' | 'medium' | 'low' | 'none'
  checks: { key: string; status: 'ok' | 'warn' | 'info'; text: string }[]
  tools: { name: string; status: string; summary: string | null; error: string | null; duration_ms: number; arguments: Record<string, unknown> }[]
  sources: { number?: number; title?: string; document_title?: string; page?: number | null; cited?: boolean }[]
  model: string | null
  trace_id: string | null
  duration_ms: number | null
  prompt_tokens: number | null
  completion_tokens: number | null
}


// ---------- meetings ----------
export interface Meeting {
  id: string
  lead_id: string
  lead_name: string | null
  organizer_id: string | null
  organizer_name: string | null
  title: string
  starts_at: string
  duration_minutes: number
  location: string | null
  agenda: string | null
  status: 'scheduled' | 'done' | 'cancelled'
  summary: string | null
  created_at: string
}
export interface MeetingList {
  items: Meeting[]
  total: number
}
export interface NewMeeting {
  lead_id: string
  title: string
  starts_at: string
  duration_minutes: number
  location?: string | null
  agenda?: string | null
}
export interface ProposedTask {
  title: string
  due_in_days: number | null
}
export interface MeetingNotesDraft {
  summary: string
  tasks: ProposedTask[]
  model: string
}
export interface ApprovedNotes {
  summary: string
  tasks: { title: string; due_at: string | null }[]
}

// ---------- pinned charts ----------
export interface PinnedChart {
  id: string
  title: string
  shared: boolean
  mine: boolean
  owner_name: string | null
  query: Record<string, unknown>
  result: AnalyticsResult | null
  error: string | null
  created_at: string
}

// ---------- data quality ----------
export interface QualitySummary {
  total_leads: number
  clean_leads: number
  score_pct: number
  issue_counts: Record<string, number>
  issue_labels: Record<string, string>
  duplicate_groups: number
  duplicate_leads: number
  scanned_limit_hit: boolean
}
export interface IssueLead {
  id: string
  name: string
  email: string | null
  phone: string | null
  issues: string[]
}
export interface DupLead {
  id: string
  name: string
  email: string | null
  phone: string | null
  company: string | null
  city: string | null
  status: string
  created_at: string
  completeness: number
}
export interface DupGroup {
  id: string
  confidence: 'high' | 'medium'
  reasons: string[]
  leads: DupLead[]
  suggested_keep_id: string
  hidden_members: number
}
export interface MergePreview {
  keep_id: string
  keep_name: string
  merging: string[]
  fills: Record<string, string>
  fill_sources: Record<string, string>
  conflicts: { field: string; kept: string; dropped: string; from: string }[]
  custom_fills: string[]
  last_contacted_changes: boolean
  moves: Record<string, number>
}

export interface Sale {
  id: string
  amount: number
  sold_at: string
  lead_id: string | null
  salesperson_id: string | null
}

export interface SaleInput {
  amount: number
  sold_at?: string
  lead_id?: string
  salesperson_id?: string
  mark_won?: boolean
}

// ---------- quotes & invoices ----------
export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'declined'
export type QuoteFilter = QuoteStatus | 'unpaid' | 'paid'

export interface QuoteLine {
  description: string
  quantity: number
  unit_price: number
}

export interface QuoteInput {
  title: string
  items: QuoteLine[]
  tax_percent: number
  valid_until: string | null
  seller_details: string
  notes: string
}

export interface Quote {
  id: string
  number: string
  invoice_number: string | null
  status: QuoteStatus
  title: string
  lead_id: string | null
  customer_name: string
  customer_company: string | null
  customer_email: string | null
  seller_details: string
  notes: string
  items: (QuoteLine & { amount: number })[]
  tax_percent: number
  subtotal: number
  tax: number
  total: number
  valid_until: string | null
  due_date: string | null
  overdue: boolean
  sale_recorded: boolean
  accepted_at: string | null
  invoiced_at: string | null
  paid_at: string | null
  created_at: string
}
