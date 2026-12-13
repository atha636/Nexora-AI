import type { CompanyRow, PlanName } from '../../lib/types'

export function StatusBadge({ status }: { status: CompanyRow['status'] }) {
  return status === 'suspended' ? (
    <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-medium text-red-300">Suspended</span>
  ) : (
    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">Active</span>
  )
}

const PLAN_TONE: Record<PlanName, string> = {
  free: 'bg-navy-700 text-slate-300',
  pro: 'bg-brand/20 text-brand',
  enterprise: 'bg-purple-500/20 text-purple-300',
}
export function PlanBadge({ plan }: { plan: PlanName }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${PLAN_TONE[plan] ?? PLAN_TONE.free}`}>{plan}</span>
}