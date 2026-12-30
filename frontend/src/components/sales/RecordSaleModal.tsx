import { celebrate } from '../../lib/celebrate'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { authApi, errorMessage, salesApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { formatCurrency, fromDateInput } from '../../lib/format'
import type { Lead } from '../../lib/types'
import { Button } from '../ui/Button'
import { SelectField, TextField } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'

type SaleLead = Pick<Lead, 'id' | 'name' | 'status'>

const MAX_AMOUNT = 1_000_000_000

/** Today as YYYY-MM-DD in the person's own time zone. */
const today = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

function SaleForm({ lead, justWon, onClose }: { lead: SaleLead; justWon: boolean; onClose: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const { can } = useAuth()
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [who, setWho] = useState('')
  const [markWon, setMarkWon] = useState(true)
  const [error, setError] = useState<string>()
  const team = useQuery({ queryKey: ['team'], queryFn: authApi.team, enabled: can('goals.manage') })
  const earlier = useQuery({ queryKey: ['sales', lead.id], queryFn: () => salesApi.forLead(lead.id) })
  const already = (earlier.data ?? []).reduce((sum, s) => sum + s.amount, 0)

  const save = useMutation({
    mutationFn: () =>
      salesApi.create({
        lead_id: lead.id,
        amount: Number(amount),
        // Today needs no date: the server stamps the current time.
        ...(date !== today() ? { sold_at: fromDateInput(date) ?? undefined } : {}),
        ...(who ? { salesperson_id: who } : {}),
        ...(lead.status !== 'won' && markWon ? { mark_won: true } : {}),
      }),
    onSuccess: () => {
      toast.success('Sale recorded')
      celebrate()
      for (const key of [['sales'], ['leads'], ['lead', lead.id], ['dashboard'], ['analytics'], ['goals']]) {
        qc.invalidateQueries({ queryKey: key })
      }
      onClose()
    },
    onError: (e) => setError(errorMessage(e, 'Could not record the sale.')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(amount)
    if (!(n >= 0.01 && n <= MAX_AMOUNT)) return setError('Enter an amount greater than zero.')
    if (!date || date > today()) return setError('Choose today or an earlier date.')
    setError(undefined)
    save.mutate()
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-sm text-slate-400">
        {justWon ? `${lead.name} is won. Add the amount so it counts towards revenue and goals.` : `A sale for ${lead.name}.`}
      </p>
      {already > 0 && (
        <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          {formatCurrency(already)} is already recorded for this lead. Add another only if it is a new sale.
        </p>
      )}
      <TextField
        label="Amount (₹)"
        type="number"
        inputMode="decimal"
        min="0.01"
        step="any"
        autoFocus
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <TextField label="Sale date" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
      {can('goals.manage') && (
        <SelectField label="Credit to" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">The lead’s owner (or me)</option>
          {(team.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name}
            </option>
          ))}
        </SelectField>
      )}
      {!justWon && lead.status !== 'won' && (
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={markWon} onChange={(e) => setMarkWon(e.target.checked)} /> Also mark this lead as won
        </label>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          {justWon ? 'Not now' : 'Cancel'}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Record sale'}
        </Button>
      </div>
    </form>
  )
}

/** Open whenever `lead` is set. `justWon` means the lead has just been moved to "won", so recording is optional. */
export default function RecordSaleModal({ lead, justWon = false, onClose }: { lead: SaleLead | null; justWon?: boolean; onClose: () => void }) {
  return (
    <Modal open={!!lead} title={justWon ? 'Deal won' : 'Record a sale'} onClose={onClose}>
      {lead && <SaleForm key={lead.id} lead={lead} justWon={justWon} onClose={onClose} />}
    </Modal>
  )
}
