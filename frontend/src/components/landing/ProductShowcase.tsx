import { useRef, useState, type KeyboardEvent } from 'react'

export const SCREENS = [
  { id: 'dashboard', label: 'Dashboard', text: 'Pipeline, revenue and what needs you today, from your own records.' },
  { id: 'analytics', label: 'Analytics', text: 'Ask a question about your sales and get the chart with a plain explanation.' },
  { id: 'leads', label: 'CRM', text: 'Filter, score and update leads. The assistant works on the same records.' },
  { id: 'approvals', label: 'Approvals', text: 'Read exactly what will be sent, then approve or reject it.' },
]

/** Tabs over real screenshots of the app (sample data). Each screen exists in a dark and a light version. */
export default function ProductShowcase() {
  const [active, setActive] = useState(0)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const screen = SCREENS[active]

  const onKeyDown = (e: KeyboardEvent) => {
    const last = SCREENS.length - 1
    const next = { ArrowRight: active === last ? 0 : active + 1, ArrowLeft: active === 0 ? last : active - 1, Home: 0, End: last }[e.key]
    if (next === undefined) return
    e.preventDefault()
    setActive(next)
    tabs.current[next]?.focus()
  }

  return (
    <div>
      <div role="tablist" aria-label="Product screens" className="mx-auto flex w-full max-w-md gap-1 rounded-full border border-line bg-navy-900 p-1" onKeyDown={onKeyDown}>
        {SCREENS.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => { tabs.current[i] = el }}
            type="button"
            role="tab"
            id={`screen-tab-${s.id}`}
            aria-selected={i === active}
            aria-controls="screen-panel"
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`min-h-10 flex-1 cursor-pointer rounded-full px-2 text-sm font-medium ${i === active ? 'bg-primary text-on-primary' : 'text-slate-400 hover:text-white'}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div id="screen-panel" role="tabpanel" aria-labelledby={`screen-tab-${screen.id}`} className="mt-6">
        <p className="text-center text-sm text-slate-400">{screen.text}</p>
        <div className="nx-frame mt-5 overflow-hidden rounded-2xl border border-line bg-navy-900 p-1.5 sm:p-2">
          {(['dark', 'light'] as const).map((theme) => (
            <img
              key={`${screen.id}-${theme}`}
              src={`/landing/${screen.id}-${theme}.webp`}
              alt={`The ${screen.label} screen of Nexora AI with sample data`}
              width={1440}
              height={900}
              loading="lazy"
              decoding="async"
              className={`nx-only-${theme} nx-fade-in h-auto w-full rounded-xl`}
            />
          ))}
        </div>
        <p className="mt-3 text-center text-xs text-slate-500">Real screens from the app, filled with sample data.</p>
      </div>
    </div>
  )
}
