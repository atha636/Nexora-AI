import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PinOff, Users } from 'lucide-react'
import { Card, Skeleton } from '../ui/Card'
import { useToast } from '../ui/Toast'
import AnalyticsResultView from '../analytics/AnalyticsResultView'
import { errorMessage, pinnedApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'

/** Charts people pinned from the Analytics page or the AI chat. Hidden when there are none, like the goals card. */
export default function PinnedCharts() {
  const { can } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const pins = useQuery({ queryKey: ['pinned-charts'], queryFn: pinnedApi.list })
  const refresh = () => qc.invalidateQueries({ queryKey: ['pinned-charts'] })
  const unpin = useMutation({
    mutationFn: (id: string) => pinnedApi.remove(id),
    onSuccess: () => {
      toast.success('Chart unpinned')
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const share = useMutation({
    mutationFn: (v: { id: string; shared: boolean }) => pinnedApi.update(v.id, { shared: v.shared }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (pins.isLoading) return <Skeleton className="h-56 w-full" />
  const items = pins.data ?? []
  if (pins.isError || items.length === 0) return null
  const manager = can('team.view_work')

  return (
    <section aria-label="Pinned charts" className="grid gap-4 lg:grid-cols-2">
      {items.map((p) => (
        <Card key={p.id} className="p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="min-w-0 truncate text-sm font-semibold text-slate-200" title={p.title}>
              {p.title}
            </h2>
            <div className="flex shrink-0 items-center gap-1">
              {p.shared && (
                <span className="inline-flex items-center gap-1 rounded-full bg-navy-700 px-2 py-0.5 text-[11px] text-slate-300" title={p.mine ? 'Shown to the whole team' : `Shared by ${p.owner_name ?? 'a teammate'}`}>
                  <Users className="h-3 w-3" aria-hidden /> Team
                </span>
              )}
              {manager && p.mine && (
                <button type="button" onClick={() => share.mutate({ id: p.id, shared: !p.shared })} className="rounded-md px-2 py-1 text-xs text-slate-400 hover:text-white">
                  {p.shared ? 'Make private' : 'Share'}
                </button>
              )}
              {(p.mine || manager) && (
                <button type="button" aria-label={`Unpin ${p.title}`} title="Unpin" onClick={() => unpin.mutate(p.id)} className="rounded-md p-1.5 text-slate-400 hover:text-red-400">
                  <PinOff className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          {p.result ? (
            <AnalyticsResultView result={p.result} compact />
          ) : (
            <p role="alert" className="text-sm text-red-400">
              {p.error ?? 'Could not load this chart.'}
            </p>
          )}
        </Card>
      ))}
    </section>
  )
}