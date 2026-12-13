import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Card, Skeleton } from '../components/ui/Card'
import { SelectField } from '../components/ui/Field'
import { errorMessage, platformApi } from '../lib/api'
import { formatDateTime } from '../lib/format'

export const ACTION_LABELS: Record<string, string> = {
  'company.plan_changed': 'Changed plan or limits',
  'company.suspended': 'Suspended company',
  'company.unsuspended': 'Reactivated company',
  'support.view_started': 'Started a support view',
  'support.view_ended': 'Ended a support view',
  'support.request': 'Page opened in a support view',
}

export default function PlatformAudit() {
  const [params] = useSearchParams()
  const companyId = params.get('company') ?? undefined
  const [action, setAction] = useState('')
  const [requests, setRequests] = useState(false)
  const log = useQuery({
    queryKey: ['platform', 'audit', companyId, action, requests],
    queryFn: () => platformApi.audit({ company_id: companyId, action: action || undefined, include_requests: requests, limit: 200 }),
    retry: false,
  })
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link to="/platform" className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden /> Platform console</Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Platform audit log</h1>
        <p className="mt-1 text-sm text-slate-400">Who did what to which company. Entries can’t be edited or deleted from here, and they hold no customer data.</p>
      </div>
      <Card className="flex flex-wrap items-end gap-4 p-4">
        <div className="w-64">
          <SelectField label="Action" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All actions</option>
            {Object.entries(ACTION_LABELS).filter(([k]) => k !== 'support.request').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-300">
          <input type="checkbox" checked={requests} onChange={(e) => setRequests(e.target.checked)} /> Include every page opened in support views
        </label>
        {companyId && <Link to="/platform/audit" className="pb-2 text-sm text-brand hover:underline">Show all companies</Link>}
      </Card>
      <Card className="overflow-hidden">
        {log.isLoading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>
        ) : log.isError ? (
          <p role="alert" className="p-6 text-sm text-red-300">{errorMessage(log.error, 'Could not load the audit log.')}</p>
        ) : log.data && log.data.items.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-400">Nothing logged yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {log.data?.items.map((e) => {
              const reason = typeof e.details?.reason === 'string' ? e.details.reason : null
              const path = e.action === 'support.request' ? `${String(e.details?.method ?? '')} ${String(e.details?.path ?? '')}` : null
              return (
                <li key={e.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p><span className="font-medium">{ACTION_LABELS[e.action] ?? e.action}</span>{e.organization_name && <> · <span className="text-slate-300">{e.organization_name}</span></>}</p>
                    <time className="text-xs text-slate-500" dateTime={e.created_at}>{formatDateTime(e.created_at)}</time>
                  </div>
                  <p className="text-xs text-slate-500">{e.actor_email}</p>
                  {reason && <p className="mt-1 text-slate-400">“{reason}”</p>}
                  {path && <p className="mt-1 font-mono text-xs text-slate-400">{path}</p>}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}