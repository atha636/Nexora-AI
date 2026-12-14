import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { customFieldsApi, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { parseOptions } from '../../lib/customFields'
import { FIELD_TYPES, type CustomField, type CustomFieldType } from '../../lib/types'
import { Button } from '../ui/Button'
import { Skeleton } from '../ui/Card'
import { SelectField, TextField, inputClass } from '../ui/Field'
import { ConfirmDialog, Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'

const TYPE_LABEL: Record<CustomFieldType, string> = { text: 'Text', number: 'Number', date: 'Date', select: 'Choice', checkbox: 'Yes / no' }
const MAX_FIELDS = 20

/** Lets people who manage settings add their own fields to leads (Budget, Property type, Renewal date…). */
export default function CustomFieldsManager() {
  const { can } = useAuth()
  if (!can('settings.manage')) return null
  return <Manager />
}

function Manager() {
  const toast = useToast()
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['custom-fields'], queryFn: () => customFieldsApi.list() })
  const fields = list.data ?? []
  const [label, setLabel] = useState('')
  const [type, setType] = useState<CustomFieldType>('text')
  const [options, setOptions] = useState('')
  const [editing, setEditing] = useState<CustomField | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [editOptions, setEditOptions] = useState('')
  const [deleting, setDeleting] = useState<CustomField | null>(null)

  const refresh = () => qc.invalidateQueries({ queryKey: ['custom-fields'] })
  const fail = (e: unknown) => toast.error(errorMessage(e))

  const create = useMutation({
    mutationFn: () => customFieldsApi.create({ label: label.trim(), field_type: type, ...(type === 'select' ? { options: parseOptions(options) } : {}) }),
    onSuccess: () => { setLabel(''); setOptions(''); toast.success('Field added'); refresh() },
    onError: fail,
  })
  const update = useMutation({
    mutationFn: (f: CustomField) => customFieldsApi.update(f.id, { label: editLabel.trim(), ...(f.field_type === 'select' ? { options: parseOptions(editOptions) } : {}) }),
    onSuccess: () => { setEditing(null); refresh() },
    onError: fail,
  })
  const remove = useMutation({
    mutationFn: (id: string) => customFieldsApi.remove(id),
    onSuccess: () => { setDeleting(null); refresh(); qc.invalidateQueries({ queryKey: ['leads'] }) },
    onError: (e) => { fail(e); setDeleting(null) },
  })
  const reorder = useMutation({ mutationFn: (ids: string[]) => customFieldsApi.reorder(ids), onSuccess: refresh, onError: fail })

  const move = (i: number, d: -1 | 1) => {
    const ids = fields.map((f) => f.id)
    ;[ids[i], ids[i + d]] = [ids[i + d], ids[i]]
    reorder.mutate(ids)
  }
  const canAdd = label.trim().length > 0 && (type !== 'select' || parseOptions(options).length > 0) && fields.length < MAX_FIELDS
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (canAdd) create.mutate()
  }
  const startEdit = (f: CustomField) => { setEditing(f); setEditLabel(f.label); setEditOptions((f.options ?? []).join('\n')) }

  return (
    <div className="mt-6 border-t border-line pt-6">
      <h3 className="text-sm font-semibold">Custom lead fields</h3>
      <p className="mt-1 text-sm text-slate-400">Add the details your team tracks on every lead. They appear on the lead form and the lead page.</p>

      {list.isLoading ? <Skeleton className="mt-3 h-16" /> : list.isError ? (
        <p role="alert" className="mt-3 text-sm text-red-300">{errorMessage(list.error, 'Could not load the fields.')}</p>
      ) : fields.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No custom fields yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
          {fields.map((f, i) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{f.label}</p>
                <p className="truncate text-xs text-slate-500">{TYPE_LABEL[f.field_type]}{f.options ? ` · ${f.options.join(', ')}` : ''}</p>
              </div>
              <button aria-label={`Move ${f.label} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)} className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
              <button aria-label={`Move ${f.label} down`} disabled={i === fields.length - 1 || reorder.isPending} onClick={() => move(i, 1)} className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
              <button aria-label={`Edit ${f.label}`} onClick={() => startEdit(f)} className="rounded p-1 text-slate-400 hover:text-white"><Pencil className="h-4 w-4" /></button>
              <button aria-label={`Delete ${f.label}`} onClick={() => setDeleting(f)} className="rounded p-1 text-slate-400 hover:text-red-300"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-[1fr_10rem]">
        <TextField label="New field name" placeholder="e.g. Budget" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
        <SelectField label="Type" value={type} onChange={(e) => setType(e.target.value as CustomFieldType)}>
          {FIELD_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </SelectField>
        {type === 'select' && (
          <div className="sm:col-span-2">
            <label htmlFor="cf-options" className="mb-1 block text-sm font-medium text-slate-300">Choices</label>
            <textarea id="cf-options" rows={2} className={inputClass} placeholder="Flat, Villa, Plot (commas or new lines)" value={options} onChange={(e) => setOptions(e.target.value)} />
          </div>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" disabled={!canAdd || create.isPending}><Plus className="h-4 w-4" aria-hidden /> {create.isPending ? 'Adding…' : 'Add field'}</Button>
          {fields.length >= MAX_FIELDS && <span className="ml-3 text-xs text-slate-500">You’ve reached the limit of {MAX_FIELDS} fields.</span>}
        </div>
      </form>

      <Modal open={!!editing} title={`Edit ${editing?.label ?? 'field'}`} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={(e) => { e.preventDefault(); update.mutate(editing) }} className="space-y-4">
            <TextField label="Name" maxLength={60} value={editLabel} onChange={(e) => setEditLabel(e.target.value)} />
            {editing.field_type === 'select' && (
              <div>
                <label htmlFor="cf-edit-options" className="mb-1 block text-sm font-medium text-slate-300">Choices</label>
                <textarea id="cf-edit-options" rows={3} className={inputClass} value={editOptions} onChange={(e) => setEditOptions(e.target.value)} />
                <p className="mt-1 text-xs text-slate-500">Leads that already use a removed choice keep showing it until edited.</p>
              </div>
            )}
            <p className="text-xs text-slate-500">The type can’t change after a field is created, so existing values stay valid.</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={!editLabel.trim() || update.isPending}>{update.isPending ? 'Saving…' : 'Save'}</Button>
            </div>
          </form>
        )}
      </Modal>
      <ConfirmDialog
        open={!!deleting}
        title="Delete field"
        message={`Remove “${deleting?.label}” from every lead? The values already entered will no longer be shown.`}
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}