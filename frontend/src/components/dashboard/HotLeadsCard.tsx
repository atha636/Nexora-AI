import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import ScoreBadge from '../leads/ScoreBadge'
import { Card, Skeleton } from '../ui/Card'
import { errorMessage, scoringApi } from '../../lib/api'

/** The open leads most worth a call today, best first. */
export default function HotLeadsCard() {
  const q = useQuery({ queryKey: ['scoring', 'hot'], queryFn: () => scoringApi.hotLeads(6) })
  const leads = q.data ?? []
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-slate-200">Leads to call first</h2>
      <p className="mt-0.5 text-xs text-slate-500">Open leads with the highest score</p>
      <div className="mt-3">
        {q.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : q.isError ? (
          <p role="alert" className="text-sm text-red-400">
            {errorMessage(q.error, 'Could not load leads.')}{' '}
            <button className="underline" onClick={() => q.refetch()}>
              Retry
            </button>
          </p>
        ) : leads.length === 0 ? (
          <p className="text-sm text-slate-500">No open leads yet. Add one and it will be scored here.</p>
        ) : (
          <ul className="divide-y divide-line">
            {leads.map((l) => (
              <li key={l.lead_id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <Link to={`/leads/${l.lead_id}`} className="block truncate text-sm font-medium hover:text-electric">
                    {l.name}
                  </Link>
                  <p className="truncate text-xs text-slate-500">{[l.company, l.city].filter(Boolean).join(' · ') || l.status}</p>
                  {l.next_action && l.next_action.kind !== 'none' && <p className="truncate text-xs text-electric">Next: {l.next_action.title}</p>}
                </div>
                <ScoreBadge band={l.band} score={l.score} title={l.reasons.map((r) => `${r.label} (${r.points})`).join(', ')} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}