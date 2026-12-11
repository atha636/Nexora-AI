import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Plus, Target } from 'lucide-react'
import { useState } from 'react'
import GoalCard from '../components/goals/GoalCard'
import GoalForm from '../components/goals/GoalForm'
import { Button } from '../components/ui/Button'
import { Card, Skeleton } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { authApi, errorMessage, goalsApi } from '../lib/api'
import { useAuth } from '../lib/auth'
import { currentMonth, monthTitle, shiftMonth } from '../lib/goals'
import type { Goal } from '../lib/types'

export default function Goals() {
  const { can } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const now = currentMonth()
  const [month, setMonth] = useState(now)
  const [form, setForm] = useState<{ editing: Goal | null } | null>(null)
  const [deleting, setDeleting] = useState<Goal | null>(null)
  const goals = useQuery({ queryKey: ['goals', month], queryFn: () => goalsApi.list(month) })
  const team = useQuery({ queryKey: ['team'], queryFn: authApi.team, enabled: can('goals.manage') })
  const remove = useMutation({
    mutationFn: (g: Goal) => goalsApi.remove(g.id),
    onSuccess: () => {
      toast.success('Goal removed')
      setDeleting(null)
      qc.invalidateQueries({ queryKey: ['goals'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const list = goals.data ?? []
  const teamGoals = list.filter((g) => g.salesperson_id === null)
  const people = list.filter((g) => g.salesperson_id !== null)
  const canSet = can('goals.manage') && month >= now

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sales goals</h1>
          <p className="mt-1 text-sm text-slate-400">Monthly targets for the team and for each salesperson, tracked from recorded sales.</p>
        </div>
        {canSet && (
          <Button onClick={() => setForm({ editing: null })}>
            <Plus className="size-4" aria-hidden /> Set a goal
          </Button>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl border border-line px-2 py-1.5">
        <Button variant="ghost" aria-label="Previous month" className="!px-2" onClick={() => setMonth(shiftMonth(month, -1))}>
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <div className="text-center" aria-live="polite">
          <p className="font-medium">{monthTitle(month)}</p>
          {month !== now && (
            <button type="button" className="text-xs text-electric hover:underline" onClick={() => setMonth(now)}>
              Back to this month
            </button>
          )}
        </div>
        <Button variant="ghost" aria-label="Next month" className="!px-2" onClick={() => setMonth(shiftMonth(month, 1))}>
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>

      {goals.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2" aria-busy="true">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : goals.isError ? (
        <Card className="p-8 text-center text-sm text-red-400" role="alert">
          {errorMessage(goals.error, 'Could not load goals.')}{' '}
          <button className="underline" onClick={() => goals.refetch()}>
            Retry
          </button>
        </Card>
      ) : list.length === 0 ? (
        <Card className="grid place-items-center gap-3 p-10 text-center">
          <Target className="size-8 text-slate-500" aria-hidden />
          <p className="text-sm text-slate-400">
            {canSet ? `No goals for ${monthTitle(month)} yet. Set one to start tracking progress.` : `No goals were set for ${monthTitle(month)}.`}
          </p>
          {canSet && <Button onClick={() => setForm({ editing: null })}>Set a goal</Button>}
        </Card>
      ) : (
        <>
          {teamGoals.length > 0 && (
            <section aria-label="Team goals" className="grid gap-4 md:grid-cols-2">
              {teamGoals.map((g) => (
                <GoalCard key={g.id} goal={g} big onEdit={(x) => setForm({ editing: x })} onDelete={setDeleting} />
              ))}
            </section>
          )}
          {people.length > 0 && (
            <section aria-label="Individual goals">
              <h2 className="mb-3 text-sm font-semibold text-slate-200">Individual goals</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {people.map((g) => (
                  <GoalCard key={g.id} goal={g} onEdit={(x) => setForm({ editing: x })} onDelete={setDeleting} />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {form && <GoalForm key={form.editing?.id ?? 'new'} open month={month} editing={form.editing} team={team.data ?? []} onClose={() => setForm(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title="Remove this goal?"
        message="Sales are not affected. Only the target is removed."
        confirmLabel="Remove"
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}