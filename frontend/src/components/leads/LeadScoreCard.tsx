import { useQuery } from '@tanstack/react-query'
import { Card, Skeleton } from '../ui/Card'
import ScoreBadge from './ScoreBadge'
import { scoringApi } from '../../lib/api'

/** Why a lead has the score it has: every point added or removed, in plain words. */
export default function LeadScoreCard({ leadId }: { leadId: string }) {
  const q = useQuery({ queryKey: ['lead', leadId, 'score'], queryFn: () => scoringApi.lead(leadId) })
  if (q.isLoading) return <Skeleton className="h-24 w-full" />
  if (q.isError || !q.data) return null
  const s = q.data
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">Lead score</h2>
        {s.band === 'closed' ? <span className="text-xs text-slate-500">Not scored: this lead is closed</span> : <ScoreBadge band={s.band} score={s.score} />}
      </div>
      {s.band !== 'closed' && (
        <>
          <div
            role="meter"
            aria-label="Lead score"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={s.score}
            className="mb-3 h-2 overflow-hidden rounded-full bg-white/10"
          >
            <div className="h-full rounded-full bg-brand" style={{ width: `${s.score}%` }} />
          </div>
          <ul className="space-y-1 text-sm">
            {s.reasons.map((r) => (
              <li key={r.label} className="flex justify-between gap-3">
                <span className="text-slate-300">{r.label}</span>
                <span className={r.points < 0 ? 'text-red-400' : 'text-emerald-400'}>
                  {r.points > 0 ? '+' : ''}
                  {r.points}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">Scores are rule-based and update as you contact the lead, add notes or plan follow-ups.</p>
        </>
      )}
    </Card>
  )
}