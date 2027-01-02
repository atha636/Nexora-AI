import { useQuery } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { quotesApi } from '../../lib/api'
import { Button } from '../ui/Button'
import { Card, Skeleton } from '../ui/Card'
import QuoteBadge from './QuoteBadge'
import QuoteFormModal from './QuoteFormModal'
import { formatMoney } from './quoteUtils'

export default function LeadQuotes({ leadId }: { leadId: string }) {
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const quotes = useQuery({ queryKey: ['quotes', 'lead', leadId], queryFn: () => quotesApi.list({ lead_id: leadId }) })
  const rows = quotes.data?.items ?? []
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <FileText className="h-4 w-4 text-brand" aria-hidden /> Quotes and invoices
        </h2>
        <Button variant="outline" className="!py-1.5" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" aria-hidden /> New quote
        </Button>
      </div>
      {quotes.isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : quotes.isError ? (
        <p role="alert" className="text-sm text-red-400">Could not load quotes.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No quotes for this lead yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((q) => (
            <li key={q.id}>
              <Link to={`/quotes/${q.id}`} className="flex items-center gap-3 rounded py-2 text-sm hover:bg-navy-700">
                <span className="shrink-0 text-xs text-slate-500">{q.invoice_number ?? q.number}</span>
                <span className="min-w-0 flex-1 truncate">{q.title}</span>
                <span className="font-medium tabular-nums">{formatMoney(q.total)}</span>
                <QuoteBadge quote={q} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <QuoteFormModal leadId={leadId} onClose={() => setAdding(false)} onSaved={(q) => navigate(`/quotes/${q.id}`)} />
      )}
    </Card>
  )
}
