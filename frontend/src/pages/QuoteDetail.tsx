import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import QuoteBadge from '../components/quotes/QuoteBadge'
import QuoteDocument from '../components/quotes/QuoteDocument'
import QuoteFormModal from '../components/quotes/QuoteFormModal'
import { formatMoney } from '../components/quotes/quoteUtils'
import { Button } from '../components/ui/Button'
import { Card, Skeleton } from '../components/ui/Card'
import { TextField } from '../components/ui/Field'
import { ConfirmDialog, Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { errorMessage, quotesApi } from '../lib/api'
import { useAuth } from '../lib/auth'
import { celebrate } from '../lib/celebrate'
import type { Quote } from '../lib/types'

export default function QuoteDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const qc = useQueryClient()
  const { user, can } = useAuth()
  const [dialog, setDialog] = useState<'edit' | 'accept' | 'invoice' | 'delete' | null>(null)
  const [recordSale, setRecordSale] = useState(true)
  const [due, setDue] = useState('')
  const quote = useQuery({ queryKey: ['quotes', id], queryFn: () => quotesApi.get(id), retry: false })

  // The browser names a saved PDF after the page title.
  const q = quote.data
  const fileName = q ? `${q.invoice_number ?? q.number} ${q.customer_name}` : ''
  useEffect(() => {
    if (!fileName) return
    const before = document.title
    document.title = fileName
    return () => {
      document.title = before
    }
  }, [fileName])

  const step = useMutation({
    mutationFn: (run: () => Promise<Quote>) => run(),
    onSuccess: (saved) => {
      setDialog(null)
      qc.setQueryData(['quotes', id], saved)
      // Accepting can create a sale and win the lead, so revenue and the CRM change too.
      for (const key of ['quotes', 'sales', 'dashboard', 'analytics', 'goals', 'leads']) qc.invalidateQueries({ queryKey: [key] })
      if (saved.lead_id) qc.invalidateQueries({ queryKey: ['lead', saved.lead_id] })
    },
    onError: (e) => {
      setDialog(null)
      toast.error(errorMessage(e))
      qc.invalidateQueries({ queryKey: ['quotes', id] })
    },
  })
  const remove = useMutation({
    mutationFn: () => quotesApi.remove(id),
    onSuccess: () => {
      toast.success('Draft deleted')
      qc.removeQueries({ queryKey: ['quotes', id] })
      qc.invalidateQueries({ queryKey: ['quotes'] })
      navigate('/quotes', { replace: true })
    },
    onError: (e) => {
      setDialog(null)
      toast.error(errorMessage(e))
    },
  })

  const back = (
    <Link to="/quotes" className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white print:hidden">
      <ArrowLeft className="h-4 w-4" aria-hidden /> All quotes
    </Link>
  )
  if (quote.isLoading) return <div className="mx-auto max-w-3xl space-y-4" aria-busy="true">{back}<Skeleton className="h-96 w-full" /></div>
  if (!q || !user) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        {back}
        <Card className="p-10 text-center text-sm text-slate-400" role="alert">{errorMessage(quote.error, 'Quote not found.')}</Card>
      </div>
    )
  }

  const busy = step.isPending
  const button = (text: string, onClick: () => void, variant: 'primary' | 'outline' | 'danger' = 'outline') => (
    <Button variant={variant} disabled={busy} onClick={onClick}>{text}</Button>
  )
  const undecided = q.status === 'draft' || q.status === 'sent'

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {back}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <h1 className="text-xl font-semibold tracking-tight">{q.invoice_number ?? q.number}</h1>
        <QuoteBadge quote={q} />
        {q.lead_id && <Link to={`/leads/${q.lead_id}`} className="text-sm text-brand underline">Open lead</Link>}
        <div className="ml-auto flex flex-wrap gap-2">
          {q.status === 'draft' && button('Edit', () => setDialog('edit'))}
          {q.status === 'draft' && button('Mark as sent', () => step.mutate(() => quotesApi.send(q.id)))}
          {undecided && button('Declined', () => step.mutate(() => quotesApi.decline(q.id)))}
          {undecided && button('Accepted', () => setDialog('accept'), 'primary')}
          {(q.status === 'sent' || q.status === 'declined') && button('Reopen', () => step.mutate(() => quotesApi.reopen(q.id)))}
          {q.status === 'accepted' && !q.invoice_number && button('Create invoice', () => setDialog('invoice'), 'primary')}
          {q.invoice_number && !q.paid_at && button('Mark as paid', () => step.mutate(async () => {
            const saved = await quotesApi.paid(q.id)
            celebrate()
            return saved
          }), 'primary')}
          {q.paid_at && can('goals.manage') && button('Undo paid', () => step.mutate(() => quotesApi.undoPaid(q.id)))}
          {q.status === 'draft' && button('Delete', () => setDialog('delete'), 'danger')}
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden /> Print / Save PDF
          </Button>
        </div>
      </div>
      <p className="text-xs text-slate-500 print:hidden">
        Nothing is emailed from here. Save the PDF and send it to your customer, then mark it as sent.
      </p>

      <QuoteDocument quote={q} org={user.organization} />

      {dialog === 'edit' && (
        <QuoteFormModal quote={q} onClose={() => setDialog(null)} onSaved={(saved) => { qc.setQueryData(['quotes', id], saved); setDialog(null) }} />
      )}
      <Modal open={dialog === 'accept'} title="Customer accepted?" onClose={() => setDialog(null)}>
        <label className="flex items-start gap-2 text-sm text-slate-300">
          <input type="checkbox" className="mt-1" checked={recordSale} onChange={(e) => setRecordSale(e.target.checked)} />
          <span>
            Record {formatMoney(q.subtotal)} (before tax) as a sale{q.lead_id ? ' and mark the lead won' : ''}.
            <span className="block text-xs text-slate-500">Untick this if you already recorded the sale yourself.</span>
          </span>
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button>
          <Button disabled={busy} onClick={() => step.mutate(async () => {
            const saved = await quotesApi.accept(q.id, recordSale)
            if (saved.sale_recorded) celebrate()
            return saved
          })}>Mark accepted</Button>
        </div>
      </Modal>
      <Modal open={dialog === 'invoice'} title="Create invoice" onClose={() => setDialog(null)}>
        <TextField label="Payment due date (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        <p className="mt-2 text-xs text-slate-500">The invoice gets its own number and can’t be deleted afterwards.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button>
          <Button disabled={busy} onClick={() => step.mutate(() => quotesApi.invoice(q.id, due || null))}>Create</Button>
        </div>
      </Modal>
      <ConfirmDialog
        open={dialog === 'delete'}
        title="Delete this draft?"
        message={`${q.number} will be removed.`}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setDialog(null)}
      />
    </div>
  )
}
