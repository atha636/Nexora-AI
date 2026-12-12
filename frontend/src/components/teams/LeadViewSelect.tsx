import { useId } from 'react'
import { LEAD_SCOPES, type LeadScope } from '../../lib/types'
import { inputClass } from '../ui/Field'

const RANK: Record<LeadScope, number> = { own: 0, team: 1, all: 2 }

/** "Which leads can they see?" Options wider than `max` (the signed-in person's own view) are disabled,
 *  mirroring the server, which refuses to give anyone a wider view than the person making the change. */
export default function LeadViewSelect({
  value,
  onChange,
  max = 'all',
  disabled,
  label = 'Which leads can they see?',
}: {
  value: LeadScope
  onChange: (v: LeadScope) => void
  max?: LeadScope
  disabled?: boolean
  label?: string
}) {
  const id = useId()
  const hint = LEAD_SCOPES.find((s) => s.value === value)?.hint
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-300">
        {label}
      </label>
      <select id={id} className={inputClass} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as LeadScope)}>
        {LEAD_SCOPES.map((s) => (
          <option key={s.value} value={s.value} disabled={RANK[s.value] > RANK[max] && s.value !== value}>
            {s.label}
          </option>
        ))}
      </select>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}