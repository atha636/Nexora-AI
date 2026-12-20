import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CalendarPlus, Check, Download, FileText, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import { Card, Skeleton } from '../ui/Card'
import { inputClass } from '../ui/Field'
import { useToast } from '../ui/Toast'
import { errorMessage, meetingsApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { saveBlob } from '../../lib/download'
import { localInputToIso, nextHour, whenLabel } from '../../lib/meetings'
import type { Meeting } from '../../lib/types'
import MeetingNotesModal from './MeetingNotesModal'

const STATUS_TONE: Record<Meeting['status'], string> = {
  scheduled: 'bg-sky-500/15 text-sky-300',
  done: 'bg-brand/15 text-brand',
  cancelled: 'bg-navy-700 text-slate-400',
}

/** Meetings with one lead: schedule, add to a calendar, and turn a transcript into notes and follow-ups. */
export default function LeadMeetings({ leadId }: { leadId: string }) {
  const { user, can } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [start, setStart] = useState(nextHour())
  const [minutes, setMinutes] = useState(30)
  const [place, setPlace] = useState('')
  const [notesFor, setNotesFor] = useState<Meeting | null>(null)

  const meetings = useQuery({ queryKey: ['meetings', 'lead', leadId], queryFn: () => meetingsApi.list({ lead_id: leadId, state: 'all' }) })
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['meetings'] })
    qc.invalidateQueries({ queryKey: ['tasks'] })
    qc.invalidateQueries({ queryKey: ['tasks-summary'] })
    qc.invalidateQueries({ queryKey: ['lead'] }) // the lead's timeline records meeting events
  }

  const create = useMutation({
    mutationFn: () => meetingsApi.create({ lead_id: leadId, title: title.trim(), starts_at: localInputToIso(start)!, duration_minutes: minutes, location: place.trim() || null }),
    onSuccess: () => {
      setTitle('')
      setPlace('')
      setAdding(false)
      toast.success('Meeting scheduled')
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not schedule the meeting.')),
  })
  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: Meeting['status'] }) => meetingsApi.update(v.id, { status: v.status }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => meetingsApi.remove(id),
    onSuccess: () => {
      toast.success('Meeting deleted')
      refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const download = async (m: Meeting) => {
    try {
      saveBlob(await meetingsApi.calendar(m.id), 'meeting.ics')
    } catch (e) {
      toast.error(errorMessage(e, 'Could not download the calendar file.'))
    }
  }

  const items = meetings.data?.items ?? []
  const canEdit = (m: Meeting) => can('team.view_work') || m.organizer_id === user?.id
  const valid = title.trim().length > 0 && localInputToIso(start) !== null

  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">Meetings</h2>
        <Button variant="outline" className="px-3 py-1.5 text-xs" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          <CalendarPlus className="h-4 w-4" aria-hidden /> Schedule
        </Button>
      </div>
      {adding && (
        <form
          className="mb-4 space-y-2 rounded-xl border border-line p-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            if (valid) create.mutate()
          }}
        >
          <input aria-label="Meeting title" className={inputClass} placeholder="e.g. Pricing call" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <input type="datetime-local" aria-label="Starts at" value={start} onChange={(e) => setStart(e.target.value)} className="rounded-lg border border-line bg-navy-950 px-2 py-2 text-sm text-slate-200" />
            <select aria-label="Duration" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="rounded-lg border border-line bg-navy-950 px-2 py-2 text-sm text-slate-200">
              {[15, 30, 45, 60, 90].map((n) => (
                <option key={n} value={n}>
                  {n} min
                </option>
              ))}
            </select>
            <input aria-label="Location or link" className={`${inputClass} min-w-0 flex-1`} placeholder="Zoom link or place (optional)" maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending ? 'Saving…' : 'Save meeting'}
            </Button>
          </div>
        </form>
      )}
      {meetings.isLoading ? (
        <Skeleton className="h-12 w-full" />
      ) : meetings.isError ? (
        <p role="alert" className="text-sm text-red-400">
          {errorMessage(meetings.error, 'Could not load meetings.')}
        </p>
      ) : items.length === 0 ? (
        <p className="py-2 text-sm text-slate-500">No meetings yet. Schedule one and add it to your calendar.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((m) => (
            <li key={m.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-medium text-slate-100">
                    <CalendarDays className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                    <span className="break-words">{m.title}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${STATUS_TONE[m.status]}`}>{m.status}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {whenLabel(m.starts_at, m.duration_minutes)}
                    {m.location ? ` · ${m.location}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={`Add ${m.title} to calendar`} title="Add to calendar" onClick={() => download(m)} className="rounded-md p-1.5 text-slate-400 hover:text-white">
                    <Download className="h-4 w-4" />
                  </button>
                  {canEdit(m) && (
                    <>
                      <button type="button" aria-label={`Notes for ${m.title}`} title="AI meeting notes" onClick={() => setNotesFor(m)} className="rounded-md p-1.5 text-slate-400 hover:text-white">
                        <FileText className="h-4 w-4" />
                      </button>
                      {m.status === 'scheduled' && (
                        <button type="button" aria-label={`Mark ${m.title} done`} title="Mark done" onClick={() => setStatus.mutate({ id: m.id, status: 'done' })} className="rounded-md p-1.5 text-slate-400 hover:text-brand">
                          <Check className="h-4 w-4" />
                        </button>
                      )}
                      <button type="button" aria-label={`Delete ${m.title}`} title="Delete" onClick={() => remove.mutate(m.id)} className="rounded-md p-1.5 text-slate-400 hover:text-red-400">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
              {m.summary && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-navy-950 p-3 text-xs leading-relaxed text-slate-300">{m.summary}</p>}
            </li>
          ))}
        </ul>
      )}
      <MeetingNotesModal
        meeting={notesFor}
        onClose={() => setNotesFor(null)}
        onSaved={() => {
          setNotesFor(null)
          refresh()
        }}
      />
    </Card>
  )
}