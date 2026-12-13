import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Ban, Eye, RotateCcw, ScrollText } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PlanBadge, StatusBadge } from '../components/platform/badges'
import { Button } from '../components/ui/Button'
import { Card, Skeleton } from '../components/ui/Card'
import { SelectField, TextField, inputClass } from '../components/ui/Field'
import { ConfirmDialog, Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { errorMessage, platformApi, supportStore } from '../lib/api'
import { formatDate, formatDateTime, timeAgo } from '../lib/format'
import type { CompanyDetail, LimitKey, PlanChange, PlanName } from '../lib/types'
import { ACTION_LABELS } from './PlatformAudit'

const LIMITS: { key: LimitKey; field: 'member_limit' | 'lead_limit' | 'document_limit'; label: string }[] = [
  { key: 'members', field: 'member_limit', label: 'People' },
  { key: 'leads', field: 'lead_limit', label: 'Leads' },
  { key: 'documents', field: 'document_limit', label: 'Documents' },
]

/** A reason box shared by suspend and view-as. The server insists on ten characters; this just helps earlier. */
function ReasonModal({ open, title, intro, confirm, busy, onClose, onSubmit }: {
  open: boolean; title: string; intro: string; confirm: string; busy: boolean; onClose: () => void; onSubmit: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const ok = reason.trim().length >= 10
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (ok) onSubmit(reason.trim())
  }
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-300">{intro}</p>
        <div>
          <label htmlFor="reason" className="mb-1 block text-sm font-medium text-slate-300">Reason</label>
          <textarea id="reason" rows={3} maxLength={300} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Ticket 4821: owner says leads are missing" />
          <p className="mt-1 text-xs text-slate-500">At least 10 characters. It is saved in the audit log.</p>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={!ok || busy}>{busy ? 'Working…' : confirm}</Button>
        </div>
      </form>
    </Modal>
  )
}

function PlanCard({ c, onSaved }: { c: CompanyDetail; onSaved: (d: CompanyDetail) => void }) {
  const toast = useToast()
  const [plan, setPlan] = useState<PlanName>(c.plan)
  // Empty box = "use the plan's number"; a number = this company's own limit.
  const initial = (k: LimitKey) => (c.usage[k].overridden && c.usage[k].limit !== null ? String(c.usage[k].limit) : '')
  const [vals, setVals] = useState<Record<LimitKey, string>>({ members: initial('members'), leads: initial('leads'), documents: initial('documents') })
  const save = useMutation({
    mutationFn: (body: PlanChange) => platformApi.changePlan(c.id, body),
    onSuccess: (d) => { toast.success('Plan saved'); onSaved(d) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body: PlanChange = { plan }
    for (const { key, field } of LIMITS) body[field] = vals[key].trim() === '' ? null : Number(vals[key])
    save.mutate(body)
  }
  const bad = LIMITS.some(({ key }) => vals[key].trim() !== '' && !/^\d+$/.test(vals[key].trim()))
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">Plan and limits</h2>
      <p className="mt-1 text-sm text-slate-400">Leave a limit empty to use the plan’s own number. Existing data is never deleted when a limit is lowered; the company just can’t add more.</p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div className="max-w-xs">
          <SelectField label="Plan" value={plan} onChange={(e) => setPlan(e.target.value as PlanName)}>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="enterprise">Enterprise</option>
          </SelectField>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {LIMITS.map(({ key, label }) => (
            <div key={key}>
              <TextField label={`${label} limit`} inputMode="numeric" placeholder="Plan default" value={vals[key]} onChange={(e) => setVals({ ...vals, [key]: e.target.value })} />
              <p className="mt-1 text-xs text-slate-500">
                Using {c.usage[key].used} of {c.usage[key].limit ?? 'unlimited'}{c.usage[key].overridden ? ' (custom)' : ''}
              </p>
            </div>
          ))}
        </div>
        <Button type="submit" disabled={save.isPending || bad}>{save.isPending ? 'Saving…' : 'Save plan'}</Button>
        {bad && <p role="alert" className="text-xs text-red-400">Limits must be whole numbers.</p>}
      </form>
    </Card>
  )
}

export default function PlatformCompany() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const toast = useToast()
  const [modal, setModal] = useState<'suspend' | 'view' | 'unsuspend' | null>(null)
  const company = useQuery({ queryKey: ['platform', 'company', id], queryFn: () => platformApi.company(id), retry: false })
  const refresh = (d: CompanyDetail) => {
    qc.setQueryData(['platform', 'company', id], d)
    qc.invalidateQueries({ queryKey: ['platform', 'companies'] })
    qc.invalidateQueries({ queryKey: ['platform', 'overview'] })
    qc.invalidateQueries({ queryKey: ['platform', 'audit'] })
  }
  const fail = (e: unknown) => { toast.error(errorMessage(e)); setModal(null) }
  const suspend = useMutation({ mutationFn: (reason: string) => platformApi.suspend(id, reason), onSuccess: (d) => { toast.success('Company suspended'); setModal(null); refresh(d) }, onError: fail })
  const unsuspend = useMutation({ mutationFn: () => platformApi.unsuspend(id), onSuccess: (d) => { toast.success('Company reactivated'); setModal(null); refresh(d) }, onError: fail })
  const view = useMutation({
    mutationFn: (reason: string) => platformApi.startView(id, reason),
    onSuccess: (s) => {
      // The token is kept in this tab only; the app then opens as that company, read-only, with a banner.
      supportStore.set({ token: s.token, session_id: s.session_id, expires_at: s.expires_at, organization_name: s.organization_name })
      window.location.assign('/dashboard')
    },
    onError: fail,
  })

  if (company.isLoading) return <div className="mx-auto max-w-4xl space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40" /><Skeleton className="h-56" /></div>
  if (company.isError || !company.data) {
    return (
      <div className="mx-auto max-w-4xl space-y-3">
        <Link to="/platform" className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden /> Platform console</Link>
        <Card role="alert" className="p-6 text-sm text-red-300">{errorMessage(company.error, 'Company not found.')}</Card>
      </div>
    )
  }
  const c = company.data
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/platform" className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden /> Platform console</Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">{c.name} <StatusBadge status={c.status} /> <PlanBadge plan={c.plan} /></h1>
          <p className="mt-1 text-sm text-slate-400">
            Joined {formatDate(c.created_at)} · {c.last_activity ? `last active ${timeAgo(c.last_activity)}` : 'no activity yet'}
          </p>
          <p className="mt-1 text-sm text-slate-400">Owner: {c.owners.length ? c.owners.map((o) => `${o.full_name} (${o.email})`).join(', ') : '—'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setModal('view')}><Eye className="h-4 w-4" aria-hidden /> View as company</Button>
          {c.status === 'suspended'
            ? <Button onClick={() => setModal('unsuspend')}><RotateCcw className="h-4 w-4" aria-hidden /> Reactivate</Button>
            : <Button variant="danger" onClick={() => setModal('suspend')}><Ban className="h-4 w-4" aria-hidden /> Suspend</Button>}
        </div>
      </div>

      {c.status === 'suspended' && (
        <Card role="status" className="border-red-500/40 bg-red-500/5 p-4 text-sm">
          <p className="font-medium text-red-300">Suspended {c.suspended_at ? formatDateTime(c.suspended_at) : ''}</p>
          {c.suspended_reason && <p className="mt-1 text-slate-300">“{c.suspended_reason}”</p>}
          <p className="mt-1 text-xs text-slate-500">Nobody there can use the app, their public forms and invite links are off, and no data is lost.</p>
        </Card>
      )}

      <PlanCard key={`${c.plan}-${JSON.stringify(c.usage)}`} c={c} onSaved={refresh} />

      <Card className="p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Recent platform activity</h2>
          <Link to={`/platform/audit?company=${c.id}`} className="inline-flex items-center gap-1 text-sm text-brand hover:underline"><ScrollText className="h-4 w-4" aria-hidden /> Full log</Link>
        </div>
        {c.recent_audit.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Nobody from the platform has touched this company.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line text-sm">
            {c.recent_audit.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{ACTION_LABELS[e.action] ?? e.action} <span className="text-slate-500">· {e.actor_email}</span></span>
                <time className="text-xs text-slate-500" dateTime={e.created_at}>{formatDateTime(e.created_at)}</time>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ReasonModal open={modal === 'suspend'} title={`Suspend ${c.name}`} intro="Everyone in this company is locked out until you reactivate it. Their data is kept." confirm="Suspend company" busy={suspend.isPending} onClose={() => setModal(null)} onSubmit={(r) => suspend.mutate(r)} />
      <ReasonModal open={modal === 'view'} title={`View ${c.name} as support`} intro="You will see the company exactly as its admins do, but read-only, for 30 minutes. The owners are notified, and your reason is shown to them." confirm="Start viewing" busy={view.isPending} onClose={() => setModal(null)} onSubmit={(r) => view.mutate(r)} />
      <ConfirmDialog open={modal === 'unsuspend'} title="Reactivate company" message={`Let everyone at ${c.name} sign in and use Nexora again?`} confirmLabel="Reactivate" busy={unsuspend.isPending} onConfirm={() => unsuspend.mutate()} onCancel={() => setModal(null)} />
    </div>
  )
}