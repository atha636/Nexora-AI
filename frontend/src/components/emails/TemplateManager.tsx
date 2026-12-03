import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle, Mail, Pencil, Plus, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import { inputClass, SelectField, TextField } from '../ui/Field'
import { ConfirmDialog, Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { errorMessage, templatesApi } from '../../lib/api'
import type { MessageTemplate, TemplateInput, TemplateKind } from '../../lib/types'

const EMPTY: TemplateInput = { name: '', kind: 'email', subject: '', body: '' }

/** The whole template library in one modal: a list, and a form to add or change one. */
export default function TemplateManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const list = useQuery({ queryKey: ['templates'], queryFn: templatesApi.list, enabled: open })
  const meta = useQuery({ queryKey: ['templates', 'meta'], queryFn: templatesApi.meta, enabled: open })
  const [form, setForm] = useState<{ id: string | null; input: TemplateInput } | null>(null)
  const [deleting, setDeleting] = useState<MessageTemplate | null>(null)
  const [error, setError] = useState('')
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  const done = () => {
    qc.invalidateQueries({ queryKey: ['templates'] })
    setForm(null)
  }
  const save = useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: TemplateInput }) => (id ? templatesApi.update(id, input) : templatesApi.create(input)),
    onSuccess: () => {
      toast.success('Template saved')
      done()
    },
    onError: (e) => setError(errorMessage(e, 'Could not save the template.')),
  })
  const remove = useMutation({
    mutationFn: (t: MessageTemplate) => templatesApi.remove(t.id),
    onSuccess: () => {
      toast.success('Template deleted')
      setDeleting(null)
      qc.invalidateQueries({ queryKey: ['templates'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const set = (patch: Partial<TemplateInput>) => form && setForm({ ...form, input: { ...form.input, ...patch } })
  const insert = (key: string) => {
    if (!form) return
    const el = bodyRef.current
    const token = `{{${key}}}`
    const at = el?.selectionStart ?? form.input.body.length
    const end = el?.selectionEnd ?? at
    const body = form.input.body.slice(0, at) + token + form.input.body.slice(end)
    set({ body })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(at + token.length, at + token.length)
    })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!form) return
    setError('')
    const i = form.input
    save.mutate({ id: form.id, input: { ...i, name: i.name.trim(), subject: i.kind === 'whatsapp' ? '' : i.subject.trim(), body: i.body.trim() } })
  }

  const templates = list.data ?? []
  const wa = meta.data?.whatsapp_max ?? 1000

  return (
    <Modal open={open} title={form ? (form.id ? 'Edit template' : 'New template') : 'Message templates'} onClose={onClose}>
      {form ? (
        <form onSubmit={submit} className="space-y-3" noValidate>
          <TextField label="Name" value={form.input.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} autoFocus />
          <SelectField label="Type" value={form.input.kind} onChange={(e) => set({ kind: e.target.value as TemplateKind })}>
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp message</option>
          </SelectField>
          {form.input.kind === 'email' && <TextField label="Subject" value={form.input.subject} maxLength={200} onChange={(e) => set({ subject: e.target.value })} />}
          <div>
            <label htmlFor="tpl-body" className="mb-1 block text-sm font-medium text-slate-300">
              Message
            </label>
            <textarea
              id="tpl-body"
              ref={bodyRef}
              rows={6}
              className={inputClass}
              maxLength={form.input.kind === 'whatsapp' ? wa : 5000}
              value={form.input.body}
              onChange={(e) => set({ body: e.target.value })}
            />
            {form.input.kind === 'whatsapp' && <p className="mt-1 text-right text-xs text-slate-500">{form.input.body.length}/{wa}</p>}
          </div>
          <div>
            <p className="mb-1 text-xs text-slate-400">Click to add a detail that is filled in for each lead:</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(meta.data?.placeholders ?? {}).map(([key, hint]) => (
                <button key={key} type="button" title={hint} className="rounded-full border border-line px-2.5 py-0.5 text-xs text-slate-300 hover:bg-white/10" onClick={() => insert(key)}>
                  {`{{${key}}}`}
                </button>
              ))}
            </div>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>
              Back
            </Button>
            <Button type="submit" disabled={save.isPending || !form.input.name.trim() || !form.input.body.trim()}>
              {save.isPending ? 'Saving…' : 'Save template'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-slate-400">Reusable messages shared with your team. Details like the lead's name are filled in for you.</p>
            <Button onClick={() => { setError(''); setForm({ id: null, input: EMPTY }) }}>
              <Plus className="size-4" aria-hidden /> New
            </Button>
          </div>
          {list.isLoading ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : list.isError ? (
            <p role="alert" className="text-sm text-red-400">
              {errorMessage(list.error, 'Could not load templates.')}
            </p>
          ) : templates.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-slate-500">No templates yet. Save the follow-up you write most often.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {templates.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                      {t.kind === 'email' ? <Mail className="size-3.5 shrink-0 text-slate-400" aria-label="Email" /> : <MessageCircle className="size-3.5 shrink-0 text-emerald-400" aria-label="WhatsApp" />}
                      <span className="truncate">{t.name}</span>
                    </p>
                    <p className="truncate text-xs text-slate-500">{t.kind === 'email' ? t.subject : t.body}</p>
                  </div>
                  {t.can_edit && (
                    <div className="flex shrink-0">
                      <button type="button" aria-label={`Edit ${t.name}`} className="rounded p-1.5 text-slate-400 hover:bg-white/10" onClick={() => { setError(''); setForm({ id: t.id, input: { name: t.name, kind: t.kind, subject: t.subject, body: t.body } }) }}>
                        <Pencil className="size-4" aria-hidden />
                      </button>
                      <button type="button" aria-label={`Delete ${t.name}`} className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-red-400" onClick={() => setDeleting(t)}>
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ConfirmDialog open={deleting !== null} title="Delete this template?" message="Drafts already made from it are not affected." confirmLabel="Delete" busy={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </Modal>
  )
}