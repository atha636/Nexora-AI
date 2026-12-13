import { useQuery } from '@tanstack/react-query'
import { Building2, ScrollText, Search, ShieldAlert, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PlanBadge, StatusBadge } from '../components/platform/badges'
import { Card, Skeleton } from '../components/ui/Card'
import { SelectField, TextField } from '../components/ui/Field'
import { Button } from '../components/ui/Button'
import { errorMessage, platformApi } from '../lib/api'
import { formatDate, timeAgo } from '../lib/format'

function Kpi({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </Card>
  )
}

export default function Platform() {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [plan, setPlan] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 15

  const overview = useQuery({ queryKey: ['platform', 'overview'], queryFn: platformApi.overview, retry: false })
  const list = useQuery({
    queryKey: ['platform', 'companies', q, status, plan, page],
    queryFn: () => platformApi.companies({ q: q || undefined, status: status || undefined, plan: plan || undefined, page, page_size: pageSize }),
    retry: false,
    placeholderData: (prev) => prev,
  })
  const o = overview.data
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / pageSize)) : 1

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <ShieldAlert className="h-6 w-6 text-brand" aria-hidden /> Platform console
          </h1>
          <p className="mt-1 text-sm text-slate-400">Every company on Nexora. Everything you do here is written to the audit log.</p>
        </div>
        <Link to="/platform/audit" className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-slate-200 hover:bg-navy-700">
          <ScrollText className="h-4 w-4" aria-hidden /> Audit log
        </Link>
      </div>

      {overview.isError && (
        <Card role="alert" className="border-red-500/40 p-4 text-sm text-red-300">
          {errorMessage(overview.error, 'Could not open the console.')}
          <p className="mt-1 text-xs text-red-300/80">The console needs a platform-admin account with two-factor login turned on (Settings → Two-factor login).</p>
        </Card>
      )}

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {overview.isLoading
          ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)
          : o && (
              <>
                <Kpi label="Companies" value={o.companies} hint={`${o.new_last_30_days} new in 30 days`} />
                <Kpi label="Suspended" value={o.suspended} hint={`${o.active} active`} />
                <Kpi label="People / leads" value={`${o.members} / ${o.leads}`} />
                <Kpi label="Support views open" value={o.open_support_sessions} hint={Object.entries(o.by_plan).map(([k, v]) => `${v} ${k}`).join(' · ')} />
              </>
            )}
      </section>

      <Card className="p-4">
        <form role="search" onSubmit={(e) => e.preventDefault()} className="grid gap-3 sm:grid-cols-[1fr_10rem_10rem]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-[2.1rem] h-4 w-4 text-slate-500" aria-hidden />
            <TextField label="Find a company" placeholder="Company name or owner email" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} style={{ paddingLeft: '2.25rem' }} />
          </div>
          <SelectField label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </SelectField>
          <SelectField label="Plan" value={plan} onChange={(e) => { setPlan(e.target.value); setPage(1) }}>
            <option value="">All</option>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="enterprise">Enterprise</option>
          </SelectField>
        </form>
      </Card>

      <Card className="overflow-hidden">
        {list.isLoading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : list.isError ? (
          <p role="alert" className="p-6 text-sm text-red-300">{errorMessage(list.error, 'Could not load companies.')}</p>
        ) : list.data && list.data.items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            <Building2 className="mx-auto mb-2 h-8 w-8 text-slate-600" aria-hidden />
            No company matches that search.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Company</th>
                  <th scope="col" className="px-4 py-3">Owner</th>
                  <th scope="col" className="px-4 py-3">Plan</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3 text-right"><Users className="ml-auto h-4 w-4" aria-label="People" /></th>
                  <th scope="col" className="px-4 py-3 text-right">Leads</th>
                  <th scope="col" className="px-4 py-3">Last active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.data?.items.map((c) => (
                  <tr key={c.id} className="hover:bg-navy-800/60">
                    <td className="px-4 py-3">
                      <Link to={`/platform/companies/${c.id}`} className="font-medium text-white hover:text-brand">{c.name}</Link>
                      <p className="text-xs text-slate-500">Joined {formatDate(c.created_at)}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{c.owner?.email ?? '—'}</td>
                    <td className="px-4 py-3"><PlanBadge plan={c.plan} /></td>
                    <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.members}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.leads}</td>
                    <td className="px-4 py-3 text-slate-400">{c.last_activity ? timeAgo(c.last_activity) : 'never'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && list.data.total > pageSize && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm text-slate-400">
            <span>Page {page} of {pages} · {list.data.total} companies</span>
            <div className="flex gap-2">
              <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}