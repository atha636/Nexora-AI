import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import QuoteBadge from '../components/quotes/QuoteBadge'
import { formatMoney } from '../components/quotes/quoteUtils'
import { Card, Skeleton } from '../components/ui/Card'
import { errorMessage, quotesApi } from '../lib/api'
import { formatDate } from '../lib/format'
import type { QuoteFilter } from '../lib/types'

const FILTERS: [QuoteFilter | '', string][] = [
  ['', 'All'], ['draft', 'Drafts'], ['sent', 'Sent'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['unpaid', 'Unpaid'], ['paid', 'Paid'],
]

export default function Quotes() {
  const [show, setShow] = useState<QuoteFilter | ''>('')
  const quotes = useQuery({ queryKey: ['quotes', 'all', show], queryFn: () => quotesApi.list(show ? { show } : {}) })
  const rows = quotes.data?.items ?? []
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Quotes and invoices</h1>
          <p className="mt-1 text-sm text-slate-400">Start a new quote from a lead’s page.</p>
        </div>
        {quotes.data && (
          <p className="text-sm text-slate-400">
            Waiting to be paid: <strong className="text-lg text-slate-100">{formatMoney(quotes.data.unpaid_total)}</strong>
          </p>
        )}
      </div>
      <div role="group" aria-label="Filter" className="flex flex-wrap gap-2">
        {FILTERS.map(([key, label]) => (
          <button
            key={label}
            aria-pressed={show === key}
            onClick={() => setShow(key)}
            className={`rounded-full border px-3 py-1 text-sm transition ${show === key ? 'border-brand bg-brand/10 text-white' : 'border-line text-slate-400 hover:bg-navy-700'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <Card className="p-2">
        {quotes.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : quotes.isError ? (
          <p role="alert" className="p-6 text-sm text-red-400">{errorMessage(quotes.error)}</p>
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            {show ? 'Nothing here.' : 'No quotes yet.'} <Link to="/leads" className="text-brand underline">Go to your leads</Link>
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((q) => (
              <li key={q.id}>
                <Link to={`/quotes/${q.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg p-3 text-sm hover:bg-navy-700">
                  <span className="w-20 shrink-0 text-xs text-slate-500">{q.invoice_number ?? q.number}</span>
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="block truncate font-medium">{q.title}</span>
                    <span className="block truncate text-xs text-slate-500">{q.customer_name}{q.customer_company ? ` · ${q.customer_company}` : ''}</span>
                  </span>
                  <span className="text-xs text-slate-500">{formatDate(q.created_at)}</span>
                  <span className="font-medium tabular-nums">{formatMoney(q.total)}</span>
                  <QuoteBadge quote={q} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
