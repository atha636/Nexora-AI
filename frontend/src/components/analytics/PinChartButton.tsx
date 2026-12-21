import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pin } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import { inputClass } from '../ui/Field'
import { useToast } from '../ui/Toast'
import { errorMessage, pinnedApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import type { AnalyticsResult } from '../../lib/types'

export function defaultTitle(r: AnalyticsResult): string {
  const base = `${r.metric_label}${r.group_label ? ` by ${r.group_label.toLowerCase()}` : ''} · ${r.period.label}`
  return base.slice(0, 80)
}

/** "Pin to dashboard": saves the question behind this answer, not its numbers, so the dashboard card stays current. */
export default function PinChartButton({ result }: { result: AnalyticsResult }) {
  const { can } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(() => defaultTitle(result))
  const [shared, setShared] = useState(false)
  const [done, setDone] = useState(false)

  const pin = useMutation({
    mutationFn: () => pinnedApi.pin({ title: title.trim(), query: result.query!, shared }),
    onSuccess: () => {
      toast.success('Pinned to your dashboard')
      setDone(true)
      setOpen(false)
      qc.invalidateQueries({ queryKey: ['pinned-charts'] })
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not pin this chart.')),
  })

  if (done) return <p className="mt-1 text-xs text-brand">Pinned ✓</p>
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex items-center gap-1 text-xs text-electric hover:underline">
        <Pin className="h-3.5 w-3.5" aria-hidden /> Pin to dashboard
      </button>
    )
  }
  return (
    <form
      className="mt-2 w-64 space-y-2 text-left"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (title.trim()) pin.mutate()
      }}
    >
      <input aria-label="Chart title" className={inputClass} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
      {can('team.view_work') && (
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Show to the whole team
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" className="px-3 py-1.5 text-xs" disabled={pin.isPending || !title.trim()}>
          {pin.isPending ? 'Pinning…' : 'Pin'}
        </Button>
      </div>
    </form>
  )
}