import { useMutation } from '@tanstack/react-query'
import { Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../ui/Button'
import { inputClass } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { errorMessage, meetingsApi } from '../../lib/api'
import { dateForDays } from '../../lib/meetings'
import { endOfLocalDay } from '../../lib/tasks'
import type { Meeting } from '../../lib/types'

interface Row {
  key: number
  title: string
  date: string // yyyy-mm-dd or ''
}

/** Paste what was said, review what the AI suggests, then approve. Nothing is saved until "Save notes". */
export default function MeetingNotesModal({ meeting, onClose, onSaved }: { meeting: Meeting | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [transcript, setTranscript] = useState('')
  const [summary, setSummary] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null) // null until a draft exists

  const reset = () => {
    setTranscript('')
    setSummary('')
    setRows(null)
  }
  const close = () => {
    reset()
    onClose()
  }

  const draft = useMutation({
    mutationFn: () => meetingsApi.draftNotes(meeting!.id, transcript),
    onSuccess: (d) => {
      setSummary(d.summary)
      setRows(d.tasks.map((t, i) => ({ key: i, title: t.title, date: dateForDays(t.due_in_days) })))
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not draft notes.')),
  })
  const save = useMutation({
    mutationFn: () =>
      meetingsApi.applyNotes(meeting!.id, {
        summary: summary.trim(),
        tasks: (rows ?? []).filter((r) => r.title.trim()).map((r) => ({ title: r.title.trim(), due_at: r.date ? endOfLocalDay(r.date) : null })),
      }),
    onSuccess: () => {
      toast.success('Notes saved')
      reset()
      onSaved()
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save notes.')),
  })

  const setRow = (key: number, patch: Partial<Row>) => setRows((rs) => (rs ?? []).map((r) => (r.key === key ? { ...r, ...patch } : r)))

  return (
    <Modal open={meeting !== null} title="Meeting notes" onClose={close}>
      {rows === null ? (
        <div className="space-y-3">
          <label className="block text-sm text-slate-300">
            Paste the transcript or your rough notes
            <textarea
              className={`${inputClass} mt-1 h-44`}
              maxLength={12000}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="What was discussed, what was agreed, who does what next…"
            />
          </label>
          <p className="text-xs text-slate-500">
            The AI writes a draft summary and suggested follow-ups. The text you paste is not stored, and nothing is saved until you approve it.
          </p>
          <div className="flex justify-end">
            <Button onClick={() => draft.mutate()} disabled={draft.isPending || transcript.trim().length < 20}>
              <Sparkles className="h-4 w-4" aria-hidden /> {draft.isPending ? 'Drafting…' : 'Draft notes'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="block text-sm text-slate-300">
            Summary (edit if needed)
            <textarea className={`${inputClass} mt-1 h-28`} maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <div>
            <h3 className="mb-2 text-sm font-medium text-slate-300">Suggested follow-ups</h3>
            {rows.length === 0 ? (
              <p className="text-sm text-slate-500">The AI found no clear follow-ups.</p>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-center gap-2">
                    <input aria-label="Task title" className={`${inputClass} min-w-0 flex-1`} maxLength={200} value={r.title} onChange={(e) => setRow(r.key, { title: e.target.value })} />
                    <input
                      type="date"
                      aria-label={`Due date for ${r.title}`}
                      value={r.date}
                      onChange={(e) => setRow(r.key, { date: e.target.value })}
                      className="rounded-lg border border-line bg-navy-950 px-2 py-2 text-xs text-slate-300"
                    />
                    <button type="button" aria-label={`Remove ${r.title}`} onClick={() => setRows((rs) => (rs ?? []).filter((x) => x.key !== r.key))} className="rounded-md p-1.5 text-slate-400 hover:text-red-400">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex justify-between gap-2">
            <Button variant="ghost" onClick={() => setRows(null)}>
              Back
            </Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || !summary.trim()}>
              {save.isPending ? 'Saving…' : 'Save notes'}
              {rows.filter((r) => r.title.trim()).length > 0 && ` and add ${rows.filter((r) => r.title.trim()).length} task${rows.filter((r) => r.title.trim()).length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}