import { useQuery } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import { planApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { formatDateTime } from '../../lib/format'
import { Skeleton } from '../ui/Card'
import type { LimitKey } from '../../lib/types'

const ROWS: { key: LimitKey; label: string }[] = [
  { key: 'members', label: 'People' },
  { key: 'leads', label: 'Leads' },
  { key: 'documents', label: 'Documents' },
]

/** The company's plan, how much of each limit it uses, and every time Nexora support looked at its data. */
export default function PlanAndSupport() {
  const { can } = useAuth()
  const allowed = can('settings.manage')
  const plan = useQuery({ queryKey: ['plan'], queryFn: planApi.usage, enabled: allowed, retry: false })
  const access = useQuery({ queryKey: ['support-access'], queryFn: planApi.supportAccess, enabled: allowed, retry: false })
  if (!allowed) return null
  return (
    <div className="mt-6 space-y-6 border-t border-line pt-6">
      <div>
        <h3 className="text-sm font-semibold">Plan and usage</h3>
        {plan.isLoading ? <Skeleton className="mt-3 h-20" /> : plan.data ? (
          <>
            <p className="mt-1 text-sm text-slate-400">You are on the <span className="font-medium text-slate-200">{plan.data.plan_label}</span> plan.</p>
            <ul className="mt-3 space-y-3">
              {ROWS.map(({ key, label }) => {
                const u = plan.data.usage[key]
                const pct = u.limit ? Math.min(100, Math.round((u.used / u.limit) * 100)) : 0
                return (
                  <li key={key}>
                    <div className="flex justify-between text-sm"><span>{label}</span><span className="tabular-nums text-slate-400">{u.used} / {u.limit ?? 'unlimited'}</span></div>
                    {u.limit !== null && (
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy-700" role="progressbar" aria-label={`${label} used`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                        <div className={`nx-grow h-full ${pct >= 90 ? 'bg-red-400' : pct >= 75 ? 'bg-amber-400' : 'bg-brand'}`} style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        ) : <p className="mt-2 text-sm text-slate-500">Plan details are not available right now.</p>}
      </div>
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Eye className="h-4 w-4" aria-hidden /> Support access</h3>
        <p className="mt-1 text-sm text-slate-400">Nexora staff can only look at your company read-only, with a reason, and you are told each time. This is the full list.</p>
        {access.isLoading ? <Skeleton className="mt-3 h-12" /> : access.data && access.data.length > 0 ? (
          <ul className="mt-3 divide-y divide-line text-sm">
            {access.data.map((a) => (
              <li key={a.id} className="py-2">
                <p><span className="font-medium">{a.admin_name}</span> <span className="text-slate-500">· {formatDateTime(a.started_at)}{a.ended_at ? '' : ' · may still be open'}</span></p>
                <p className="text-slate-400">“{a.reason}”</p>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-slate-500">Nobody from Nexora has looked at your data.</p>}
      </div>
    </div>
  )
}
