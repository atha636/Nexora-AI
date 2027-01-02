import type { Quote } from '../../lib/types'
import { quoteState } from './quoteUtils'

export default function QuoteBadge({ quote }: { quote: Quote }) {
  const { label, tone } = quoteState(quote)
  return <span className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{label}</span>
}
