import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Pause, Pencil, Play, Plus, Trash2, UsersRound, Wand2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../components/ui/Button'
import { Card, Skeleton } from '../components/ui/Card'
import { SelectField, TextField } from '../components/ui/Field'
import { ConfirmDialog, Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { authApi, errorMessage, rulesApi, teamsApi } from '../lib/api'
import { useAuth } from '../lib/auth'
import { titleCase } from '../lib/format'
import { LEAD_PRIORITIES, type ApplyResult, type AssignmentRule, type LeadPriority, type RuleMode, type Team } from '../lib/types'

/** "When a lead is from Delhi and High priority" — the plain-English version of a rule's conditions. */
export function describeConditions(r: Pick<AssignmentRule, 'city' | 'source' | 'priority'>): string {
  const parts = [
    r.city ? `city is ${r.city}` : null,
    r.source ? `source contains “${r.source}”` : null,
    r.priority ? `priority is ${titleCase(r.priority)}` : null,
  ].filter(Boolean)
  return parts.length ? `When ${parts.join(' and ')}` : 'Every new lead'
}

export default function Teams() {
  const { user, can } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  // Managing teams needs the permission AND a full view of the leads (the server enforces both).
  const manage = can('teams.manage') && user?.lead_scope === 'all'

  const teams = useQuery({ queryKey: ['teams'], queryFn: teamsApi.list })
  const people = useQuery({ queryKey: ['team'], queryFn: authApi.team })
  const rules = useQuery({ queryKey: ['assignment-rules'], queryFn: rulesApi.list, enabled: manage })

  const [editingTeam, setEditingTeam] = useState<Team | 'new' | null>(null)
  const [deletingTeam, setDeletingTeam] = useState<Team | null>(null)
  const [editingRule, setEditingRule] = useState<AssignmentRule | 'new' | null>(null)
  const [deletingRule, setDeletingRule] = useState<AssignmentRule | null>(null)
  const [preview, setPreview] = useState<ApplyResult | null>(null)

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['teams'] })
    qc.invalidateQueries({ queryKey: ['assignment-rules'] })
    qc.invalidateQueries({ queryKey: ['leads'] })
  }
  const fail = (e: unknown) => toast.error(errorMessage(e))

  const removeTeam = useMutation({
    mutationFn: (id: string) => teamsApi.remove(id),
    onSuccess: () => {
      toast.success('Team deleted. Its leads keep their owners.')
      setDeletingTeam(null)
      refreshAll()
    },
    onError: (e) => {
      fail(e)
      setDeletingTeam(null)
    },
  })
  const removeRule = useMutation({
    mutationFn: (id: string) => rulesApi.remove(id),
    onSuccess: () => {
      setDeletingRule(null)
      refreshAll()
    },
    onError: (e) => {
      fail(e)
      setDeletingRule(null)
    },
  })
  const patchRule = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { is_active: boolean } }) => rulesApi.update(id, body),
    onSuccess: refreshAll,
    onError: fail,
  })
  const reorder = useMutation({
    mutationFn: (ids: string[]) => rulesApi.reorder(ids),
    onSuccess: refreshAll,
    onError: fail,
  })
  const apply = useMutation({
    mutationFn: (dry: boolean) => rulesApi.apply(dry),
    onSuccess: (r) => {
      if (r.dry_run) setPreview(r)
      else {
        setPreview(null)
        toast.success(`${r.matched} lead${r.matched === 1 ? '' : 's'} filed under their teams.`)
        refreshAll()
      }
    },
    onError: fail,
  })

  const move = (index: number, by: -1 | 1) => {
    const list = rules.data ?? []
    const next = [...list]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    reorder.mutate(next.map((r) => r.id))
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <UsersRound className="h-6 w-6 text-brand" aria-hidden /> Teams &amp; assignment
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Group your people, then let new leads find the right team on their own. Teams can also decide which leads a person gets to see.
          </p>
        </div>
        {manage && (
          <Button onClick={() => setEditingTeam('new')}>
            <Plus className="h-4 w-4" aria-hidden /> New team
          </Button>
        )}
      </div>

      {!manage && (
        <p role="note" className="rounded-lg border border-line bg-navy-900/60 px-3 py-2 text-sm text-slate-400">
          {can('teams.manage')
            ? 'To change teams you need to be able to see all leads. You can look, but not edit.'
            : 'You can look at the teams. Managers and admins change them.'}
        </p>
      )}

      {/* ---------------- teams ---------------- */}
      <section aria-label="Teams" className="space-y-3">
        {teams.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
          </div>
        ) : teams.isError ? (
          <p role="alert" className="text-sm text-red-400">
            {errorMessage(teams.error)}
          </p>
        ) : (teams.data ?? []).length === 0 ? (
          <Card className="p-8 text-center">
            <p className="font-medium">No teams yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
              Make a team for each city, product or sales group. Example: “Delhi sales”.
            </p>
            {manage && (
              <Button className="mt-4" onClick={() => setEditingTeam('new')}>
                Create the first team
              </Button>
            )}
          </Card>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {teams.data!.map((t) => (
              <li key={t.id}>
                <Card className="flex h-full flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold">{t.name}</h2>
                      {t.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">{t.description}</p>}
                    </div>
                    {manage && (
                      <div className="flex shrink-0 gap-1">
                        <button aria-label={`Edit ${t.name}`} onClick={() => setEditingTeam(t)} className="rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button aria-label={`Delete ${t.name}`} onClick={() => setDeletingTeam(t)} className="rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-red-400">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {t.members.length === 0 ? (
                      <span className="text-xs text-slate-500">No one on this team yet</span>
                    ) : (
                      t.members.map((m) => (
                        <span key={m.id} className="rounded-full bg-navy-700 px-2 py-0.5 text-xs text-slate-300">
                          {m.full_name}
                        </span>
                      ))
                    )}
                  </div>
                  <p className="mt-auto text-xs text-slate-500">
                    {t.lead_count} lead{t.lead_count === 1 ? '' : 's'} filed here
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------------- rules ---------------- */}
      {manage && (
        <section aria-label="Assignment rules" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Auto-assignment rules</h2>
              <p className="text-sm text-slate-400">
                New leads (typed in, imported, from a web form or the AI assistant) are checked against these from the top. The first match wins. A lead that already has a team or an owner is never changed.
              </p>
            </div>
            <Button variant="outline" disabled={(teams.data ?? []).length === 0} onClick={() => setEditingRule('new')}>
              <Plus className="h-4 w-4" aria-hidden /> New rule
            </Button>
          </div>

          {rules.isLoading ? (
            <Skeleton className="h-24" />
          ) : rules.isError ? (
            <p role="alert" className="text-sm text-red-400">
              {errorMessage(rules.error)}
            </p>
          ) : (rules.data ?? []).length === 0 ? (
            <Card className="p-6 text-center text-sm text-slate-400">
              No rules yet. {(teams.data ?? []).length === 0 ? 'Make a team first, then add a rule.' : 'Add one, such as “city is Delhi → Delhi sales”.'}
            </Card>
          ) : (
            <Card className="divide-y divide-line">
              {rules.data!.map((r, i) => (
                <div key={r.id} className={`flex flex-wrap items-center gap-3 p-3 sm:p-4 ${r.is_active ? '' : 'opacity-60'}`}>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-navy-700 text-xs text-slate-300" aria-hidden>
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {r.name} {!r.is_active && <span className="ml-1 rounded bg-navy-700 px-1.5 py-0.5 text-xs font-normal text-slate-400">Paused</span>}
                    </p>
                    <p className="text-sm text-slate-400">
                      {describeConditions(r)} → <span className="text-slate-200">{r.team_name}</span>
                      {r.mode === 'balanced' ? ' · gives it to the least busy member' : ' · files it under the team only'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button aria-label={`Move ${r.name} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)} className="rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white disabled:opacity-30">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button aria-label={`Move ${r.name} down`} disabled={i === rules.data!.length - 1 || reorder.isPending} onClick={() => move(i, 1)} className="rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white disabled:opacity-30">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      aria-label={r.is_active ? `Pause ${r.name}` : `Resume ${r.name}`}
                      onClick={() => patchRule.mutate({ id: r.id, body: { is_active: !r.is_active } })}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white"
                    >
                      {r.is_active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    </button>
                    <button aria-label={`Edit ${r.name}`} onClick={() => setEditingRule(r)} className="rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button aria-label={`Delete ${r.name}`} onClick={() => setDeletingRule(r)} className="rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-red-400">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </Card>
          )}

          {(rules.data ?? []).some((r) => r.is_active) && (
            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="flex items-center gap-2 font-medium">
                  <Wand2 className="h-4 w-4 text-brand" aria-hidden /> Sort the leads you already have
                </p>
                <p className="text-sm text-slate-400">Runs the rules over leads that have no team and no owner. You see the numbers first, and nothing changes until you confirm.</p>
              </div>
              <Button variant="outline" disabled={apply.isPending} onClick={() => apply.mutate(true)}>
                {apply.isPending && apply.variables === true ? 'Checking…' : 'Check what would happen'}
              </Button>
            </Card>
          )}
        </section>
      )}

      <TeamModal
        key={editingTeam === null ? 'closed' : editingTeam === 'new' ? 'new' : editingTeam.id}
        team={editingTeam}
        people={people.data ?? []}
        onClose={() => setEditingTeam(null)}
        onSaved={() => {
          setEditingTeam(null)
          refreshAll()
        }}
      />
      <RuleModal
        key={editingRule === null ? 'closed-rule' : editingRule === 'new' ? 'new-rule' : editingRule.id}
        rule={editingRule}
        teams={teams.data ?? []}
        onClose={() => setEditingRule(null)}
        onSaved={() => {
          setEditingRule(null)
          refreshAll()
        }}
      />
      <ConfirmDialog
        open={!!deletingTeam}
        title="Delete this team?"
        message={deletingTeam ? `“${deletingTeam.name}” will be removed, along with any rules that send leads to it. Its leads keep their owners.` : ''}
        busy={removeTeam.isPending}
        onConfirm={() => deletingTeam && removeTeam.mutate(deletingTeam.id)}
        onCancel={() => setDeletingTeam(null)}
      />
      <ConfirmDialog
        open={!!deletingRule}
        title="Delete this rule?"
        message={deletingRule ? `“${deletingRule.name}” will stop filing new leads. Leads it already filed stay where they are.` : ''}
        busy={removeRule.isPending}
        onConfirm={() => deletingRule && removeRule.mutate(deletingRule.id)}
        onCancel={() => setDeletingRule(null)}
      />
      <Modal open={!!preview} title="Sort existing leads" onClose={() => setPreview(null)}>
        {preview && (
          <div className="space-y-3 text-sm">
            <p>
              Looked at <strong>{preview.checked}</strong> lead{preview.checked === 1 ? '' : 's'} with no team and no owner.{' '}
              <strong>{preview.matched}</strong> match a rule; {preview.unmatched} don&apos;t.
            </p>
            {preview.by_rule.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-line bg-navy-950 p-3">
                {preview.by_rule.map((b) => (
                  <li key={b.rule_id} className="flex justify-between gap-3">
                    <span className="truncate">{b.name}</span>
                    <span className="text-slate-400">{b.count}</span>
                  </li>
                ))}
              </ul>
            )}
            {preview.checked >= 1000 && <p className="text-xs text-slate-500">This looks at 1,000 leads at a time. Run it again for the next batch.</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPreview(null)}>
                Cancel
              </Button>
              <Button disabled={preview.matched === 0 || apply.isPending} onClick={() => apply.mutate(false)}>
                {apply.isPending ? 'Sorting…' : `Sort ${preview.matched} lead${preview.matched === 1 ? '' : 's'}`}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function TeamModal({
  team,
  people,
  onClose,
  onSaved,
}: {
  team: Team | 'new' | null
  people: { id: string; full_name: string; role_label: string }[]
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const existing = team && team !== 'new' ? team : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [members, setMembers] = useState<Set<string>>(new Set(existing?.members.map((m) => m.id) ?? []))

  const save = useMutation({
    mutationFn: async () => {
      if (!existing) return teamsApi.create({ name: name.trim(), description: description.trim() || undefined, member_ids: [...members] })
      await teamsApi.update(existing.id, { name: name.trim(), description: description.trim() })
      return teamsApi.setMembers(existing.id, [...members])
    },
    onSuccess: () => {
      toast.success(existing ? 'Team saved' : 'Team created')
      onSaved()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const toggle = (id: string) =>
    setMembers((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <Modal open={team !== null} title={existing ? 'Edit team' : 'New team'} onClose={onClose}>
      <form
        className="grid gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <TextField label="Team name" required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Delhi sales" />
        <TextField label="Description (optional)" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-300">Who is on this team?</legend>
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line bg-navy-950 p-2">
            {people.length === 0 ? (
              <p className="p-2 text-xs text-slate-500">No one to add yet.</p>
            ) : (
              people.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-navy-800">
                  <input type="checkbox" checked={members.has(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[var(--color-brand,#a78bfa)]" />
                  <span className="min-w-0 flex-1 truncate">{p.full_name}</span>
                  <span className="text-xs text-slate-500">{p.role_label}</span>
                </label>
              ))
            )}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending || name.trim().length < 2}>
            {save.isPending ? 'Saving…' : existing ? 'Save team' : 'Create team'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function RuleModal({
  rule,
  teams,
  onClose,
  onSaved,
}: {
  rule: AssignmentRule | 'new' | null
  teams: Team[]
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const existing = rule && rule !== 'new' ? rule : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [city, setCity] = useState(existing?.city ?? '')
  const [source, setSource] = useState(existing?.source ?? '')
  const [priority, setPriority] = useState<LeadPriority | ''>(existing?.priority ?? '')
  const [teamId, setTeamId] = useState(existing?.team_id ?? teams[0]?.id ?? '')
  const [mode, setMode] = useState<RuleMode>(existing?.mode ?? 'team')

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), city: city.trim() || null, source: source.trim() || null, priority: priority || null, team_id: teamId, mode }
      return existing ? rulesApi.update(existing.id, body) : rulesApi.create(body)
    },
    onSuccess: () => {
      toast.success(existing ? 'Rule saved' : 'Rule added')
      onSaved()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const catchAll = !city.trim() && !source.trim() && !priority

  return (
    <Modal open={rule !== null} title={existing ? 'Edit rule' : 'New rule'} onClose={onClose}>
      <form
        className="grid gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <TextField label="Rule name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Delhi leads" />
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">When a new lead…</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="is from this city" maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Any city" />
          <TextField label="has a source containing" maxLength={80} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Any source" />
        </div>
        <SelectField label="has this priority" value={priority} onChange={(e) => setPriority(e.target.value as LeadPriority | '')}>
          <option value="">Any priority</option>
          {LEAD_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {titleCase(p)}
            </option>
          ))}
        </SelectField>
        {catchAll && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-300">With no conditions this rule matches every new lead. Put it last in the list.</p>}
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">…then</p>
        <SelectField label="File it under team" required value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="And" value={mode} onChange={(e) => setMode(e.target.value as RuleMode)}>
          <option value="team">Leave the owner empty (the team picks it up)</option>
          <option value="balanced">Give it to the team member with the fewest open leads</option>
        </SelectField>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending || name.trim().length < 2 || !teamId}>
            {save.isPending ? 'Saving…' : existing ? 'Save rule' : 'Add rule'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
