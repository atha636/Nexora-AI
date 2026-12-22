import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import type { DupGroup } from '../../lib/types'

/** One set of leads that look like the same person. Pick the one to keep and which others to fold into it. */
export default function DuplicateGroupCard({ group, canMerge, onReview }: { group: DupGroup; canMerge: boolean; onReview: (keep: string, merge: string[]) => void }) {
  const [keep, setKeep] = useState(group.suggested_keep_id)
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const others = group.leads.filter((l) => l.id !== keep && !skip.has(l.id))
  const toggle = (id: string) =>
    setSkip((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${group.confidence === 'high' ? 'bg-red-500/15 text-red-300' : 'bg-amber-500/15 text-amber-300'}`}>
          {group.confidence === 'high' ? 'Very likely the same' : 'Possibly the same'}
        </span>
        <span className="text-xs text-slate-400">{group.reasons.join(' · ')}</span>
      </div>
      <ul className="divide-y divide-line">
        {group.leads.map((l) => {
          const isKeep = l.id === keep
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
              {canMerge && (
                <label className="flex items-center gap-1.5 text-xs text-slate-300">
                  <input type="radio" name={`keep-${group.id}`} aria-label={`Keep ${l.name}`} checked={isKeep} onChange={() => setKeep(l.id)} />
                  Keep
                </label>
              )}
              <div className="min-w-0 flex-1">
                <Link to={`/leads/${l.id}`} className="font-medium text-slate-100 hover:underline">
                  {l.name}
                </Link>
                <p className="truncate text-xs text-slate-400">
                  {[l.email, l.phone, l.company, l.city].filter(Boolean).join(' · ') || 'No details'} · {l.status} · {l.completeness}/8 details
                  {l.id === group.suggested_keep_id ? ' · suggested to keep' : ''}
                </p>
              </div>
              {canMerge && !isKeep && (
                <label className="flex items-center gap-1.5 text-xs text-slate-300">
                  <input type="checkbox" aria-label={`Merge ${l.name}`} checked={!skip.has(l.id)} onChange={() => toggle(l.id)} />
                  Merge in
                </label>
              )}
            </li>
          )
        })}
      </ul>
      {group.hidden_members > 0 && <p className="mt-2 text-xs text-slate-500">…and {group.hidden_members} more not shown. Merge these first, then check again.</p>}
      {canMerge && (
        <div className="mt-3 flex justify-end">
          <Button variant="outline" disabled={others.length === 0} onClick={() => onReview(keep, others.map((l) => l.id))}>
            Review merge{others.length > 0 ? ` (${others.length + 1})` : ''}
          </Button>
        </div>
      )}
    </Card>
  )
}