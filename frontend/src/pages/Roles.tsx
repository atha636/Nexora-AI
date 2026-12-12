import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Eye, Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import PermissionMatrix from '../components/roles/PermissionMatrix'
import { useRoleOverview } from '../components/roles/RoleSelect'
import LeadViewSelect from '../components/teams/LeadViewSelect'
import { Button } from '../components/ui/Button'
import { Card, Skeleton } from '../components/ui/Card'
import { SelectField, TextField, inputClass } from '../components/ui/Field'
import { ConfirmDialog, Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { errorMessage, rolesApi } from '../lib/api'
import { useAuth } from '../lib/auth'
import type { LeadScope, PermissionInfo, RoleOverview } from '../lib/types'

type Selection = { kind: 'builtin'; key: string } | { kind: 'custom'; id: string }

export default function Roles() {
  const { user, can } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const q = useRoleOverview()
  const [sel, setSel] = useState<Selection>({ kind: 'builtin', key: 'manager' })
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [draft, setDraft] = useState<Set<string>>(new Set())
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [scope, setScope] = useState<LeadScope>('all')
  const [employeeScope, setEmployeeScope] = useState<LeadScope>('all')

  const data = q.data
  const owner = user?.role === 'owner'
  const mine = useMemo(() => new Set(user?.permissions ?? []), [user])
  const manage = can('roles.manage')

  const custom = sel.kind === 'custom' ? data?.custom.find((r) => r.id === sel.id) : undefined
  const builtin = sel.kind === 'builtin' ? data?.builtin.find((b) => b.key === sel.key) : undefined
  const current = custom ?? builtin

  // Load the chosen role into the editor whenever the selection or the saved data changes.
  useEffect(() => {
    if (!current) return
    setDraft(new Set(current.permissions))
    setName(custom?.name ?? '')
    setDescription(custom?.description ?? '')
    setScope(custom?.lead_scope ?? 'all')
  }, [current?.permissions.join(','), custom?.lead_scope, custom?.name, custom?.description, sel.kind, sel.kind === 'custom' ? sel.id : sel.key]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (data) setEmployeeScope(data.employee_lead_scope)
  }, [data?.employee_lead_scope]) // eslint-disable-line react-hooks/exhaustive-deps

  // If the selected custom role disappears (deleted), fall back to a built-in one.
  useEffect(() => {
    if (data && sel.kind === 'custom' && !custom) setSel({ kind: 'builtin', key: 'manager' })
  }, [data, sel, custom])

  const dirty =
    !!custom &&
    (name.trim() !== custom.name ||
      (description.trim() || '') !== (custom.description ?? '') ||
      scope !== custom.lead_scope ||
      [...draft].sort().join() !== [...custom.permissions].sort().join())

  const refresh = () => qc.invalidateQueries({ queryKey: ['roles'] })
  const save = useMutation({
    mutationFn: () => rolesApi.update(custom!.id, { name: name.trim(), description: description.trim(), permissions: [...draft], lead_scope: scope }),
    onSuccess: () => {
      toast.success('Role saved. It applies to everyone who has it, right away.')
      refresh()
      qc.invalidateQueries({ queryKey: ['team'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const saveEmployeeScope = useMutation({
    mutationFn: () => rolesApi.setEmployeeScope(employeeScope),
    onSuccess: () => {
      toast.success('Done. Employees now see the leads you chose, right away.')
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: () => rolesApi.remove(custom!.id),
    onSuccess: () => {
      toast.success('Role deleted')
      setDeleting(false)
      refresh()
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      setDeleting(false)
    },
  })

  /** Why a box can't be changed, mirroring the server: you can't give powers you lack, and only the owner gives sensitive ones. */
  const locked = (p: PermissionInfo): string | null => {
    if (!owner && p.sensitive) return 'Only the owner can give this'
    if (!owner && !mine.has(p.key)) return "You don't have this permission yourself"
    return null
  }
  const SCOPE_RANK: Record<LeadScope, number> = { own: 0, team: 1, all: 2 }
  const yourScope: LeadScope = data?.your_lead_scope ?? 'all'
  // A role that sees more leads than you do can't be changed by you either (the server refuses it).
  const editable =
    !!custom &&
    manage &&
    !(custom.permissions.some((k) => data?.catalog.find((p) => p.key === k)?.sensitive) && !owner) &&
    SCOPE_RANK[custom.lead_scope ?? 'all'] <= SCOPE_RANK[yourScope]

  if (q.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96" />
      </div>
    )
  }
  if (q.isError || !data) {
    return (
      <p role="alert" className="text-sm text-red-400">
        {q.isError ? errorMessage(q.error) : 'Could not load roles.'}
      </p>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <ShieldCheck className="h-6 w-6 text-brand" aria-hidden /> Roles &amp; permissions
          </h1>
          <p className="mt-1 text-sm text-slate-400">Decide who in your company can do what. Changes apply straight away.</p>
        </div>
        {manage && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden /> New role
          </Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <Card className="h-fit p-2">
          <RoleList data={data} sel={sel} onSelect={setSel} />
        </Card>

        <Card className="p-4 sm:p-5">
          {!current ? null : (
            <div className="space-y-5">
              {custom ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label="Role name" value={name} maxLength={40} disabled={!editable} onChange={(e) => setName(e.target.value)} />
                  <TextField label="Description (optional)" value={description} maxLength={200} disabled={!editable} onChange={(e) => setDescription(e.target.value)} />
                </div>
              ) : (
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-semibold">
                    {builtin!.label} <Lock className="h-4 w-4 text-slate-500" aria-label="Built-in, can't be changed" />
                  </h2>
                  <p className="text-sm text-slate-400">{builtin!.summary}</p>
                  <p className="mt-1 text-xs text-slate-500">Built-in roles can&apos;t be edited. To tailor access, make a custom role.</p>
                </div>
              )}

              {custom && <LeadViewSelect value={scope} onChange={setScope} max={yourScope} disabled={!editable} />}
              {builtin && (
                <div className="rounded-lg border border-line bg-navy-900/40 p-3">
                  <p className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-300">
                    <Eye className="h-4 w-4 text-brand" aria-hidden /> Which leads can they see?
                  </p>
                  {builtin.key === 'employee' ? (
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="min-w-56 flex-1">
                        <LeadViewSelect label="Employees see" value={employeeScope} onChange={setEmployeeScope} max={yourScope} disabled={!manage} />
                      </div>
                      {manage && (
                        <Button disabled={employeeScope === data.employee_lead_scope || saveEmployeeScope.isPending} onClick={() => saveEmployeeScope.mutate()}>
                          {saveEmployeeScope.isPending ? 'Saving…' : 'Save'}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-400">Everyone with this role sees every lead in the company.</p>
                  )}
                </div>
              )}

              <PermissionMatrix
                catalog={data.catalog}
                selected={draft}
                readOnly={!editable}
                locked={locked}
                onToggle={(key) =>
                  setDraft((d) => {
                    const n = new Set(d)
                    if (n.has(key)) n.delete(key)
                    else n.add(key)
                    return n
                  })
                }
              />

              {custom && !editable && manage && (
                <p className="text-xs text-slate-500">This role has powerful permissions, so only the owner can change it.</p>
              )}
              {custom && !manage && <p className="text-xs text-slate-500">You can look but not change roles.</p>}

              {custom && editable && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                  <Button variant="ghost" onClick={() => setDeleting(true)}>
                    <Trash2 className="h-4 w-4" aria-hidden /> Delete role
                  </Button>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      disabled={!dirty}
                      onClick={() => {
                        setDraft(new Set(custom.permissions))
                        setName(custom.name)
                        setDescription(custom.description ?? '')
                        setScope(custom.lead_scope)
                      }}
                    >
                      Discard
                    </Button>
                    <Button disabled={!dirty || save.isPending || name.trim().length < 2} onClick={() => save.mutate()}>
                      {save.isPending ? 'Saving…' : 'Save changes'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      <NewRoleModal
        open={creating}
        data={data}
        locked={locked}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false)
          refresh()
          setSel({ kind: 'custom', id })
        }}
      />
      <ConfirmDialog
        open={deleting}
        title="Delete this role?"
        message={custom ? `“${custom.name}” will be removed. This only works when nobody has it.` : ''}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setDeleting(false)}
      />
    </div>
  )
}

function RoleList({ data, sel, onSelect }: { data: RoleOverview; sel: Selection; onSelect: (s: Selection) => void }) {
  const row = (active: boolean, title: string, count: number, onClick: () => void, locked = false) => (
    <li key={title}>
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        onClick={onClick}
        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${active ? 'bg-brand/15 text-brand' : 'text-slate-300 hover:bg-navy-800'}`}
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {locked && <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden />}
        <span className="rounded-full bg-navy-700 px-2 py-0.5 text-xs text-slate-400" title="People with this role">
          {count}
        </span>
      </button>
    </li>
  )
  return (
    <nav aria-label="Roles">
      <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Built-in</p>
      <ul>{data.builtin.map((b) => row(sel.kind === 'builtin' && sel.key === b.key, b.label, b.members, () => onSelect({ kind: 'builtin', key: b.key }), true))}</ul>
      <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Custom</p>
      {data.custom.length === 0 ? (
        <p className="px-3 pb-2 text-xs text-slate-500">None yet. Make one for a job that doesn&apos;t fit the built-in roles.</p>
      ) : (
        <ul>{data.custom.map((r) => row(sel.kind === 'custom' && sel.id === r.id, r.name, r.members, () => onSelect({ kind: 'custom', id: r.id })))}</ul>
      )}
    </nav>
  )
}

function NewRoleModal({
  open,
  data,
  locked,
  onClose,
  onCreated,
}: {
  open: boolean
  data: RoleOverview
  locked: (p: PermissionInfo) => string | null
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [from, setFrom] = useState('blank')
  const [scope, setScope] = useState<LeadScope>('all')

  const create = useMutation({
    mutationFn: () => {
      const source = from.startsWith('builtin:')
        ? data.builtin.find((b) => b.key === from.slice(8))?.permissions
        : from.startsWith('custom:')
          ? data.custom.find((r) => r.id === from.slice(7))?.permissions
          : []
      // Start from a copy, keeping only what this person is allowed to give.
      const allowed = new Set(data.catalog.filter((p) => locked(p) === null).map((p) => p.key))
      return rolesApi.create({ name: name.trim(), description: description.trim() || undefined, permissions: (source ?? []).filter((k) => allowed.has(k)), lead_scope: scope })
    },
    onSuccess: (r) => {
      toast.success(`Role “${r.name}” created. Choose its permissions next.`)
      setName('')
      setDescription('')
      setFrom('blank')
      setScope('all')
      onCreated(r.id)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Modal open={open} title="New role" onClose={onClose}>
      <form
        className="grid gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          create.mutate()
        }}
      >
        <TextField label="Role name" required minLength={2} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Support agent" />
        <TextField label="Description (optional)" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
        <SelectField label="Start from" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass}>
          <option value="blank">Nothing selected</option>
          {data.builtin
            .filter((b) => b.key !== 'owner')
            .map((b) => (
              <option key={b.key} value={`builtin:${b.key}`}>
                Copy of {b.label}
              </option>
            ))}
          {data.custom.map((r) => (
            <option key={r.id} value={`custom:${r.id}`}>
              Copy of {r.name}
            </option>
          ))}
        </SelectField>
        <LeadViewSelect value={scope} onChange={setScope} max={data.your_lead_scope} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={create.isPending || name.trim().length < 2}>
            {create.isPending ? 'Creating…' : 'Create role'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}