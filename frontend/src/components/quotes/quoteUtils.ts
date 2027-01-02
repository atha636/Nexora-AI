import type { Quote, QuoteLine } from '../../lib/types'

/** Money on a quote keeps the paise: the lines must add up to the total the customer pays. */
export const formatMoney = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(n)

const paise = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** A preview while typing. The server works out the real figures. */
export function previewTotals(items: QuoteLine[], taxPercent: number) {
  const subtotal = paise(items.reduce((sum, i) => sum + paise((i.quantity || 0) * (i.unit_price || 0)), 0))
  const tax = paise((subtotal * (taxPercent || 0)) / 100)
  return { subtotal, tax, total: paise(subtotal + tax) }
}

/** What to call where this quote stands, invoice state first. */
export function quoteState(q: Quote): { label: string; tone: string } {
  if (q.paid_at) return { label: 'Paid', tone: 'bg-emerald-400/15 text-emerald-300' }
  if (q.overdue) return { label: 'Overdue', tone: 'bg-red-500/15 text-red-300' }
  if (q.invoice_number) return { label: 'Invoiced', tone: 'bg-amber-400/15 text-amber-300' }
  return {
    draft: { label: 'Draft', tone: 'bg-slate-500/20 text-slate-400' },
    sent: { label: 'Sent', tone: 'bg-electric/15 text-electric' },
    accepted: { label: 'Accepted', tone: 'bg-brand/20 text-brand' },
    declined: { label: 'Declined', tone: 'bg-red-500/15 text-red-300' },
  }[q.status]
}
