import { Flame, Snowflake, Sun } from 'lucide-react'
import type { ScoreBand } from '../../lib/types'

const style = {
  hot: { cls: 'bg-orange-500/15 text-orange-300', Icon: Flame, label: 'Hot' },
  warm: { cls: 'bg-amber-400/15 text-amber-300', Icon: Sun, label: 'Warm' },
  cold: { cls: 'bg-sky-500/15 text-sky-300', Icon: Snowflake, label: 'Cold' },
} as const

/** "Hot 82". The word and the icon carry the meaning, so it never depends on colour alone. Won and lost leads show nothing. */
export default function ScoreBadge({ band, score, title }: { band: ScoreBand; score: number; title?: string }) {
  if (band === 'closed') return null
  const { cls, Icon, label } = style[band]
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      <Icon className="size-3" aria-hidden /> {label} {score}
    </span>
  )
}