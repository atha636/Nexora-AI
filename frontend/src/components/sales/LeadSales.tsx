import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IndianRupee, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { errorMessage, salesApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { formatCurrency, formatDate } from '../../lib/format'
import type { Lead, Sale } from '../../lib/types'
import { Button } from '../ui/Button'
import { Card, Skeleton } from '../ui/Card'
import { ConfirmDialog } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import RecordSaleModal from './RecordSaleModal'

export default function LeadSales({ lead }: { lead: Lead }) {
  const toast = useToast()
  const qc = useQueryClient()
  const { can } = useAuth()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Sale | null>(null)
  const sales = useQuery({ queryKey: ['sales', lead.id], queryFn: () => salesApi.forLead(lead.id) })

  const remove = useMutation({
    mutationFn: (id: string) => salesApi.remove(id),
    onSuccess: () => {
      toast.success('Sale removed')
      setRemoving(null)
      for (const key of [['sales'], ['dashboard'], ['analytics'], ['goals']]) qc.invalidateQueries({ queryKey: key })
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      setRemoving(null)
    },
  })

  const rows = sales.data ?? []
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <IndianRupee className="h-4 w-4 text-emerald-400" aria-hidden /> Sales
        </h2>
        <Button variant="outline" className="!py-1.5" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" aria-hidden /> Record sale
        </Button>
      </div>
      {sales.isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : sales.isError ? (
        <p role="alert" className="text-sm text-red-400">
          Could not load sales.
        </p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No sales recorded for this lead.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="font-medium tabular-nums">{formatCurrency(s.amount)}</span>
              <span className="text-xs text-slate-500">{formatDate(s.sold_at)}</span>
              {can('goals.manage') && (
                <button
                  aria-label={`Remove sale of ${formatCurrency(s.amount)}`}
                  className="ml-auto rounded p-1.5 text-slate-400 hover:bg-navy-700 hover:text-red-400"
                  onClick={() => setRemoving(s)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <RecordSaleModal lead={adding ? lead : null} onClose={() => setAdding(false)} />
      <ConfirmDialog
        open={!!removing}
        title="Remove this sale?"
        message={removing ? `${formatCurrency(removing.amount)} will no longer count towards revenue or goals. The lead’s status stays as it is.` : ''}
        confirmLabel="Remove"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </Card>
  )
}