import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { errorMessage, quotesApi } from '../../lib/api'
import type { Quote, QuoteInput } from '../../lib/types'
import { Button } from '../ui/Button'
import { inputClass, TextField } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { formatMoney, previewTotals } from './quoteUtils'

type Row = { description: string; quantity: string; unit_price: string }
const blank: Row = { description: '', quantity: '1', unit_price: '' }

interface Props {
  /** A new quote for this lead, or an existing draft to change. */
  leadId?: string
  quote?: Quote
  onClose: () => void
  onSaved: (q: Quote) => void
}

export default function QuoteFormModal({ leadId, quote, onClose, onSaved }: Props) {
  // A new quote starts with the business details and tax rate used last time.
  const defaults = useQuery({ queryKey: ['quotes', 'defaults'], queryFn: quotesApi.defaults, enabled: !quote, staleTime: 0, gcTime: 0 })
  return (
    <Modal open title={quote ? `Edit ${quote.number}` : 'New quote'} onClose={onClose}>
      {!quote && defaults.isLoading ? (
        <p className="text-sm text-slate-400">Loading…</p>
      ) : (
        <QuoteForm leadId={leadId} quote={quote} defaults={defaults.data} onClose={onClose} onSaved={onSaved} />
      )}
    </Modal>
  )
}

function QuoteForm({ leadId, quote, defaults, onClose, onSaved }: Props & { defaults?: { seller_details: string; tax_percent: number } }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [title, setTitle] = useState(quote?.title ?? '')
  const [rows, setRows] = useState<Row[]>(
    quote?.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unit_price: String(i.unit_price) })) ?? [blank],
  )
  const [tax, setTax] = useState(String(quote?.tax_percent ?? defaults?.tax_percent ?? 0))
  const [validUntil, setValidUntil] = useState(quote?.valid_until ?? '')
  const [seller, setSeller] = useState(quote?.seller_details ?? defaults?.seller_details ?? '')
  const [notes, setNotes] = useState(quote?.notes ?? '')

  const items = rows.map((r) => ({ description: r.description.trim(), quantity: Number(r.quantity), unit_price: Number(r.unit_price) }))
  const sums = previewTotals(items, Number(tax))
  const ready = !!title.trim() && items.every((i) => i.description && i.quantity > 0 && i.unit_price >= 0) && sums.subtotal > 0

  const save = useMutation({
    mutationFn: () => {
      const body: QuoteInput = {
        title: title.trim(), items, tax_percent: Number(tax) || 0, valid_until: validUntil || null,
        seller_details: seller.trim(), notes: notes.trim(),
      }
      return quote ? quotesApi.update(quote.id, body) : quotesApi.create(leadId!, body)
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['quotes'] })
      if (saved.lead_id) qc.invalidateQueries({ queryKey: ['lead', saved.lead_id, 'activity'] })
      onSaved(saved)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const edit = (i: number, patch: Partial<Row>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))

  return (
    <form
      className="grid gap-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (ready) save.mutate()
      }}
    >
      <TextField label="Title" value={title} maxLength={120} placeholder="Website redesign" onChange={(e) => setTitle(e.target.value)} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium text-slate-300">Items</legend>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_4.5rem_7rem_2rem] items-center gap-2">
            <input aria-label={`Item ${i + 1} description`} placeholder="Description" maxLength={200} className={inputClass} value={r.description} onChange={(e) => edit(i, { description: e.target.value })} />
            <input aria-label={`Item ${i + 1} quantity`} type="number" min="0.01" step="0.01" className={inputClass} value={r.quantity} onChange={(e) => edit(i, { quantity: e.target.value })} />
            <input aria-label={`Item ${i + 1} price`} type="number" min="0" step="0.01" placeholder="Price ₹" className={inputClass} value={r.unit_price} onChange={(e) => edit(i, { unit_price: e.target.value })} />
            <button type="button" aria-label={`Remove item ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, n) => n !== i))} className="rounded p-1.5 text-slate-400 hover:text-red-400 disabled:opacity-30">
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
        {rows.length < 50 && (
          <Button type="button" variant="ghost" className="w-fit !px-2 !py-1" onClick={() => setRows([...rows, blank])}>
            <Plus className="h-4 w-4" aria-hidden /> Add item
          </Button>
        )}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Tax (GST) %" type="number" min="0" max="100" step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} />
        <TextField label="Valid until" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
      </div>
      <label className="text-sm font-medium text-slate-300">
        Your business details
        <textarea className={`${inputClass} mt-1`} rows={3} maxLength={600} value={seller} placeholder="Address, GSTIN, bank or UPI details" onChange={(e) => setSeller(e.target.value)} />
      </label>
      <label className="text-sm font-medium text-slate-300">
        Notes for the customer
        <textarea className={`${inputClass} mt-1`} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <p className="text-right text-sm text-slate-400" aria-live="polite">
        Subtotal {formatMoney(sums.subtotal)} · Tax {formatMoney(sums.tax)} · <strong className="text-base text-slate-100">Total {formatMoney(sums.total)}</strong>
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!ready || save.isPending}>{save.isPending ? 'Saving…' : 'Save quote'}</Button>
      </div>
    </form>
  )
}
