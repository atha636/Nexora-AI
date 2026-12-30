import { Pencil, Trash2 } from 'lucide-react'
import { Card } from '../ui/Card'
import { STATUS, formatGoalValue, formatPace, goalSentence, metricLabel } from '../../lib/goals'
import type { Goal } from '../../lib/types'

/** One goal: how much is done, where today's pace line is, and a plain sentence about it. */
export default function GoalCard({
  goal,
  big,
  onEdit,
  onDelete,
}: {
  goal: Goal
  big?: boolean
  onEdit?: (g: Goal) => void
  onDelete?: (g: Goal) => void
}) {
  const who = goal.salesperson_name ?? 'Whole team'
  const status = STATUS[goal.status]
  const fill = Math.min(goal.pct, 100)
  const pace = goal.expected_by_now !== null ? Math.min((goal.expected_by_now / goal.target) * 100, 100) : null
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-200">{who}</h3>
          <p className="text-xs text-slate-500">{metricLabel(goal.metric)}</p>
        </div>
        <div className="flex items-center gap-1">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${status.cls}`}>{status.label}</span>
          {goal.can_edit && onEdit && goal.status !== 'missed' && (
            <button type="button" aria-label={`Edit goal for ${who}`} className="rounded p-1.5 text-slate-400 hover:bg-white/10" onClick={() => onEdit(goal)}>
              <Pencil className="size-4" aria-hidden />
            </button>
          )}
          {goal.can_edit && onDelete && (
            <button type="button" aria-label={`Delete goal for ${who}`} className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-red-400" onClick={() => onDelete(goal)}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </div>

      <p className={`mt-3 font-semibold tracking-tight ${big ? 'text-3xl' : 'text-xl'}`}>
        {formatGoalValue(goal.metric, goal.actual)}
        <span className="ml-2 text-sm font-normal text-slate-500">of {formatGoalValue(goal.metric, goal.target)}</span>
      </p>

      <div
        role="progressbar"
        aria-label={`${who} ${metricLabel(goal.metric)} goal`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(Math.round(goal.pct), 100)}
        aria-valuetext={`${Math.round(goal.pct)}% of the goal`}
        className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-white/10"
      >
        <div className={`nx-grow h-full rounded-full ${goal.status === 'achieved' ? 'bg-emerald-400' : goal.status === 'behind' ? 'bg-amber-400' : 'bg-brand'}`} style={{ width: `${fill}%` }} />
        {pace !== null && <div className="absolute inset-y-0 w-0.5 bg-white/70" style={{ left: `${pace}%` }} title="Where you should be today" />}
      </div>

      <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-xs text-slate-400">
        <span>{Math.round(goal.pct)}% done</span>
        {pace !== null && <span>Pace line: {formatPace(goal.metric, goal.expected_by_now ?? 0)}</span>}
      </div>
      <p className="mt-2 text-sm text-slate-300">{goalSentence(goal)}</p>
      {goal.projected !== null && goal.status !== 'achieved' && (
        <p className="mt-1 text-xs text-slate-500">At this pace you would finish near {formatGoalValue(goal.metric, goal.projected)}.</p>
      )}
    </Card>
  )
}