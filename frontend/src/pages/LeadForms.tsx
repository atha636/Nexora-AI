import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ClipboardList, Code2, Copy, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../components/ui/Button'
import { Card, Skeleton } from '../components/ui/Card'
import { SelectField, TextField, inputClass } from '../components/ui/Field'
import { ConfirmDialog, Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { authApi, errorMessage, formEmbed, formLink, leadFormsApi } from '../lib/api'
import type { LeadForm, LeadFormInput } from '../lib/types'

const EMPTY: LeadFormInput = {
  name: '', title: '', description: '', success_message: "Thanks! We'll be in touch soon.",
  ask_phone: true, ask_company: false, ask_city: false, ask_message: true, default_priority: 'medium', assigned_to: null,
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function FormEditor({ editing, onClose }: { editing: LeadForm | null; onClose: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const team = useQuery({ queryKey: ['team'], queryFn: authApi.team })
  const [v, setV] = useState<LeadFormInput>(editing ? { ...editing, description: editing.description ?? '' } : EMPTY)
  const [error, setError] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: () => {
      const body = { ...v, description: v.description?.trim() || null }
      return editing ? leadFormsApi.update(editing.id, body) : leadFormsApi.create(body)
    },
    onSuccess: () => {
      toast.success(editing ? 'Form saved' : 'Form created')
      qc.invalidateQueries({ queryKey: ['lead-forms'] })
      onClose()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const flag = (k: 'ask_phone' | 'ask_company' | 'ask_city' | 'ask_message', label: string) => (
    <label className="flex items-center gap-2 text-sm text-slate-300">
      <input type="checkbox" checked={!!v[k]} onChange={(e) => setV({ ...v, [k]: e.target.checked })} className="size-4 accent-[var(--color-brand,#a78bfa)]" />
      {label}
    </label>
  )
  function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!v.name.trim() || !v.title.trim()) return setError('Give the form a name and a title.')
    save.mutate()
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <TextField label="Internal name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={80} placeholder="Website contact" />
      <TextField label="Title visitors see" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={120} placeholder="Talk to our team" />
      <div>
        <label htmlFor="lf-desc" className="mb-1 block text-sm font-medium text-slate-300">Short description (optional)</label>
        <textarea id="lf-desc" rows={2} maxLength={500} value={v.description ?? ''} onChange={(e) => setV({ ...v, description: e.target.value })} className={inputClass} />
      </div>
      <TextField label="Message after sending" value={v.success_message ?? ''} onChange={(e) => setV({ ...v, success_message: e.target.value })} maxLength={300} />
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1 text-sm font-medium text-slate-300">Also ask for</legend>
        {flag('ask_phone', 'Phone')}
        {flag('ask_company', 'Company')}
        {flag('ask_city', 'City')}
        {flag('ask_message', 'A message')}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Priority of new leads" value={v.default_priority} onChange={(e) => setV({ ...v, default_priority: e.target.value as LeadFormInput['default_priority'] })}>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </SelectField>
        <SelectField label="Assign new leads to" value={v.assigned_to ?? ''} onChange={(e) => setV({ ...v, assigned_to: e.target.value || null })}>
          <option value="">Nobody (managers are notified)</option>
          {(team.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
        </SelectField>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save form'}</Button>
      </div>
    </form>
  )
}

function CopyButton({ text, label, icon: Icon }: { text: string; label: string; icon: typeof Copy }) {
  const toast = useToast()
  const [ok, setOk] = useState(false)
  return (
    <Button
      variant="outline"
      onClick={async () => {
        if (await copy(text)) {
          setOk(true)
          setTimeout(() => setOk(false), 1500)
        } else toast.error('Couldn’t copy. Select the text and copy it yourself.')
      }}
    >
      {ok ? <Check className="size-4 text-emerald-400" aria-hidden /> : <Icon className="size-4" aria-hidden />} {ok ? 'Copied' : label}
    </Button>
  )
}

export default function LeadForms() {
  const toast = useToast()
  const qc = useQueryClient()
  const forms = useQuery({ queryKey: ['lead-forms'], queryFn: leadFormsApi.list })
  const [editor, setEditor] = useState<{ editing: LeadForm | null } | null>(null)
  const [deleting, setDeleting] = useState<LeadForm | null>(null)
  const [rotating, setRotating] = useState<LeadForm | null>(null)
  const done = (msg: string) => () => {
    toast.success(msg)
    setDeleting(null)
    setRotating(null)
    qc.invalidateQueries({ queryKey: ['lead-forms'] })
  }
  const remove = useMutation({ mutationFn: (f: LeadForm) => leadFormsApi.remove(f.id), onSuccess: done('Form deleted. Its leads were kept.'), onError: (e) => toast.error(errorMessage(e)) })
  const rotate = useMutation({ mutationFn: (f: LeadForm) => leadFormsApi.rotate(f.id), onSuccess: done('New link created. The old one no longer works.'), onError: (e) => toast.error(errorMessage(e)) })
  const toggle = useMutation({
    mutationFn: (f: LeadForm) => leadFormsApi.update(f.id, { is_active: !f.is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lead-forms'] }),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const list = forms.data ?? []

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Lead forms</h1>
          <p className="mt-1 text-sm text-slate-400">Share a link or embed a form on your website. Every submission becomes a lead and your team is notified.</p>
        </div>
        <Button onClick={() => setEditor({ editing: null })}><Plus className="size-4" aria-hidden /> New form</Button>
      </div>

      {forms.isLoading && <Skeleton className="h-40" />}
      {forms.isError && <p role="alert" className="text-sm text-red-400">{errorMessage(forms.error)}</p>}
      {forms.isSuccess && list.length === 0 && (
        <Card className="p-10 text-center">
          <ClipboardList className="mx-auto size-8 text-slate-500" aria-hidden />
          <p className="mt-3 font-medium">No forms yet</p>
          <p className="mt-1 text-sm text-slate-400">Create one and share its link. Visitors don’t need an account.</p>
        </Card>
      )}
      <ul className="space-y-3">
        {list.map((f) => (
          <li key={f.id}>
            <Card className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{f.name} {!f.is_active && <span className="ml-1 rounded bg-navy-700 px-1.5 py-0.5 text-xs text-slate-400">Paused</span>}</p>
                  <p className="text-sm text-slate-400">{f.leads_total} lead{f.leads_total === 1 ? '' : 's'} · {f.leads_today} today</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" onClick={() => setEditor({ editing: f })}>Edit</Button>
                  <Button variant="ghost" onClick={() => toggle.mutate(f)} disabled={toggle.isPending}>{f.is_active ? 'Pause' : 'Resume'}</Button>
                  <Button variant="ghost" aria-label={`Delete ${f.name}`} onClick={() => setDeleting(f)}><Trash2 className="size-4" aria-hidden /></Button>
                </div>
              </div>
              <input readOnly aria-label={`Public link for ${f.name}`} value={formLink(f.slug)} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} font-mono text-xs`} />
              <div className="flex flex-wrap gap-2">
                <CopyButton text={formLink(f.slug)} label="Copy link" icon={Copy} />
                <CopyButton text={formEmbed(f.slug)} label="Copy embed code" icon={Code2} />
                <a href={formLink(f.slug)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-sm text-slate-200 hover:bg-navy-700">
                  <ExternalLink className="size-4" aria-hidden /> Open
                </a>
                <Button variant="ghost" onClick={() => setRotating(f)}><RefreshCw className="size-4" aria-hidden /> New link</Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <Modal open={!!editor} title={editor?.editing ? 'Edit form' : 'New form'} onClose={() => setEditor(null)}>
        {editor && <FormEditor editing={editor.editing} onClose={() => setEditor(null)} />}
      </Modal>
      <ConfirmDialog open={!!deleting} title="Delete this form?" message="The link stops working. Leads it already collected are kept." confirmLabel="Delete" busy={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
      <ConfirmDialog open={!!rotating} title="Make a new link?" message="The old link and any embed code using it will stop working right away. Use this if the link ended up somewhere it shouldn’t." confirmLabel="Make new link" busy={rotate.isPending} onConfirm={() => rotating && rotate.mutate(rotating)} onCancel={() => setRotating(null)} />
    </div>
  )
}