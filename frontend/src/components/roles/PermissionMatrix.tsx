import { Lock } from 'lucide-react'
import type { PermissionInfo } from '../../lib/types'

/** Permissions grouped by area, each with a checkbox. `locked(key)` returns why a box can't be changed, or null. */
export default function PermissionMatrix({
  catalog,
  selected,
  readOnly,
  locked,
  onToggle,
}: {
  catalog: PermissionInfo[]
  selected: Set<string>
  readOnly: boolean
  locked: (p: PermissionInfo) => string | null
  onToggle: (key: string) => void
}) {
  const groups = catalog.reduce<Record<string, PermissionInfo[]>>((acc, p) => ((acc[p.group] ??= []).push(p), acc), {})
  return (
    <div className="space-y-5">
      {Object.entries(groups).map(([group, perms]) => (
        <fieldset key={group}>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{group}</legend>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {perms.map((p) => {
              const why = readOnly ? null : locked(p)
              const disabled = readOnly || why !== null
              return (
                <li key={p.key}>
                  <label className={`flex items-start gap-3 px-3 py-2.5 ${disabled ? 'opacity-70' : 'cursor-pointer hover:bg-navy-800'}`}>
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 accent-brand"
                      checked={selected.has(p.key)}
                      disabled={disabled}
                      onChange={() => onToggle(p.key)}
                      aria-label={p.label}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {p.label}
                        {p.sensitive && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-normal text-amber-300">Owner-only to grant</span>
                        )}
                      </span>
                      <span className="block text-xs text-slate-500">{p.description}</span>
                      {why && (
                        <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                          <Lock className="h-3 w-3" aria-hidden /> {why}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </fieldset>
      ))}
    </div>
  )
}