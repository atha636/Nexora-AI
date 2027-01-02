import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { dataQualityApi, errorMessage } from '../../lib/api'

const FIELD: Record<string, string> = { email: 'Email', phone: 'Phone', company: 'Company', city: 'City', source: 'Source', assigned_to: 'Owner', team_id: 'Team' }
const TABLE: Record<string, string> = {
  tasks: 'task', lead_notes: 'note', meetings: 'meeting', sales: 'sale', quotes: 'quote', email_drafts: 'email draft', workflow_executions: 'workflow run',
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Step 2 of a merge: shows exactly what will change, and only the confirm button changes anything. */
export default function MergeDialog({ keepId, mergeIds, onClose }: { keepId: string; mergeIds: string[]; onClose: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const preview = useQuery({ queryKey: ['merge-preview', keepId, mergeIds], queryFn: () => dataQualityApi.preview(keepId, mergeIds), retry: false })
  const run = useMutation({
    mutationFn: () => dataQualityApi.merge(keepId, mergeIds),
    onSuccess: (r) => {
      toast.success(`Merged ${plural(r.merged, 'lead')}`)
      qc.invalidateQueries({ queryKey: ['data-quality'] })
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not merge these leads.')),
  })
  const p = preview.data
  const moves = p ? Object.entries(p.moves) : []

  return (
    <Modal open title="Review merge" onClose={onClose}>
      {preview.isLoading ? (
        <p className="text-sm text-slate-400">Checking what will change…</p>
      ) : preview.isError || !p ? (
        <p role="alert" className="text-sm text-red-400">
          {errorMessage(preview.error, 'Could not prepare this merge.')}
        </p>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="text-slate-300">
            Keep <strong className="text-white">{p.keep_name}</strong> and remove {p.merging.map((n) => `“${n}”`).join(', ')}.
          </p>
          <section>
            <h3 className="mb-1 font-medium text-slate-200">Filled in from the removed leads</h3>
            {Object.keys(p.fills).length === 0 && p.custom_fills.length === 0 ? (
              <p className="text-slate-500">Nothing: {p.keep_name} already has every detail.</p>
            ) : (
              <ul className="space-y-0.5 text-slate-300">
                {Object.entries(p.fills).map(([f, v]) => (
                  <li key={f}>
                    {FIELD[f] ?? f}: <span className="text-white">{v}</span> <span className="text-slate-500">(from {p.fill_sources[f]})</span>
                  </li>
                ))}
                {p.custom_fills.length > 0 && <li>Custom fields: {p.custom_fills.join(', ')}</li>}
              </ul>
            )}
          </section>
          {p.conflicts.length > 0 && (
            <section>
              <h3 className="mb-1 font-medium text-amber-300">Different values (the kept lead’s value stays)</h3>
              <ul className="space-y-0.5 text-slate-300">
                {p.conflicts.map((c, i) => (
                  <li key={i}>
                    {FIELD[c.field] ?? c.field}: keeping <span className="text-white">{c.kept}</span>, dropping <span className="line-through">{c.dropped}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h3 className="mb-1 font-medium text-slate-200">Moved to {p.keep_name}</h3>
            {moves.length === 0 ? (
              <p className="text-slate-500">No tasks, notes, meetings or sales are attached to the removed leads.</p>
            ) : (
              <p className="text-slate-300">{moves.map(([t, n]) => plural(n, TABLE[t] ?? t)).join(', ')}</p>
            )}
            {p.last_contacted_changes && <p className="mt-1 text-slate-400">The most recent “last contacted” date is kept.</p>}
          </section>
          <p className="rounded-lg bg-navy-950 p-3 text-xs text-slate-400">
            The removed leads are deleted and their own timeline is not carried over, but a “merged” entry is recorded on {p.keep_name}. This cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={run.isPending}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => run.mutate()} disabled={run.isPending}>
              {run.isPending ? 'Merging…' : `Merge ${plural(p.merging.length + 1, 'lead')}`}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}