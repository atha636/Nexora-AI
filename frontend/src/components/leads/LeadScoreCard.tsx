import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { Card, Skeleton } from '../ui/Card'
import type { NextAction } from '../../lib/types'
import ScoreBadge from './ScoreBadge'
import { scoringApi } from '../../lib/api'

/** Why a lead has the score it has: every point added or removed, in plain words. */
const URGENCY = { high: 'text-red-300 bg-red-400/10 border-red-400/30', normal: 'text-electric bg-electric/10 border-electric/30', low: 'text-slate-300 bg-white/5 border-line' }

function NextActionBox({ a, onAction }: { a: NextAction; onAction?: (kind: NextAction['kind']) => void }) {
  const actionable = a.kind === 'email' && onAction
  return (
    <div className={`mb-4 rounded-lg border px-3 py-2.5 ${URGENCY[a.urgency]}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">Next best action{a.urgency === 'high' ? ' · do this soon' : ''}</p>
      <p className="mt-0.5 text-sm font-semibold text-slate-100">{a.title}</p>
      <p className="text-xs text-slate-300">{a.detail}</p>
      {actionable && (
        <button type="button" onClick={() => onAction(a.kind)} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-electric hover:underline">
          Draft an email <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </div>
  )
}

export default function LeadScoreCard({ leadId, onAction }: { leadId: string; onAction?: (kind: NextAction['kind']) => void }) {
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
          {s.next_action && <NextActionBox a={s.next_action} onAction={onAction} />}
          <div
            role="meter"
            aria-label="Lead score"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={s.score}
            className="mb-3 h-2 overflow-hidden rounded-full bg-white/10"
          >
            <div className="nx-grow h-full rounded-full bg-brand" style={{ width: `${s.score}%` }} />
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