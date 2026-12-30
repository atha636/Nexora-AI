import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, Skeleton } from '../ui/Card'
import { STATUS, formatGoalValue, goalSentence, metricLabel } from '../../lib/goals'
import { goalsApi } from '../../lib/api'

/** This month's team goals at a glance. Hidden when no goal is set, so it never adds clutter. */
export default function GoalsCard() {
  const q = useQuery({ queryKey: ['goals', 'dashboard'], queryFn: () => goalsApi.list() })
  if (q.isLoading) return <Skeleton className="h-28 w-full" />
  const team = (q.data ?? []).filter((g) => g.salesperson_id === null)
  if (q.isError || team.length === 0) return null
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">This month's goals</h2>
        <Link to="/goals" className="text-xs text-electric hover:underline">
          See all goals
        </Link>
      </div>
      <ul className="mt-3 grid gap-4 sm:grid-cols-2">
        {team.map((g) => (
          <li key={g.id}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="text-slate-300">{metricLabel(g.metric)}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[g.status].cls}`}>{STATUS[g.status].label}</span>
            </div>
            <p className="mt-1 text-lg font-semibold">
              {formatGoalValue(g.metric, g.actual)} <span className="text-xs font-normal text-slate-500">of {formatGoalValue(g.metric, g.target)}</span>
            </p>
            <div
              role="progressbar"
              aria-label={`Team ${metricLabel(g.metric)} goal`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(Math.round(g.pct), 100)}
              className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"
            >
              <div className={`nx-grow h-full rounded-full ${g.status === 'achieved' ? 'bg-emerald-400' : g.status === 'behind' ? 'bg-amber-400' : 'bg-brand'}`} style={{ width: `${Math.min(g.pct, 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">{goalSentence(g)}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}