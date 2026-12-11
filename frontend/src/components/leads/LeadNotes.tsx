import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../ui/Button'
import { Card, Skeleton } from '../ui/Card'
import { inputClass } from '../ui/Field'
import { ConfirmDialog } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { authApi, errorMessage, notesApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { timeAgo } from '../../lib/format'
import VoiceButton from '../ui/VoiceButton'
import { activeMention, insertMention, matchPeople, mentionIds, splitBody } from '../../lib/mentions'
import type { LeadNote } from '../../lib/types'

/** A textarea where typing "@" offers teammates. Picking one inserts "@Full Name". */
function NoteBox({
  value,
  onChange,
  label,
  people,
  autoFocus,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  people: { id: string; full_name: string }[]
  autoFocus?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const valueRef = useRef(value)
  valueRef.current = value
  const listId = useId()
  const [caret, setCaret] = useState(0)
  const [index, setIndex] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const nextCaret = useRef<number | null>(null)
  const active = dismissed ? null : activeMention(value, caret)
  const options = active ? matchPeople(people, active.query) : []

  const pick = (name: string) => {
    if (!active) return
    const next = insertMention(value, active.start, caret, name)
    onChange(next.text)
    setCaret(next.caret)
    setIndex(0)
    nextCaret.current = next.caret
  }

  // Runs right after the new text is on screen, so the cursor lands after the inserted name.
  useLayoutEffect(() => {
    if (nextCaret.current === null || !ref.current) return
    ref.current.focus()
    ref.current.setSelectionRange(nextCaret.current, nextCaret.current)
    nextCaret.current = null
  }, [value])

  return (
    <div className="relative">
      <textarea
        ref={ref}
        aria-label={label}
        className={`${inputClass} min-h-20 resize-y`}
        value={value}
        maxLength={2000}
        autoFocus={autoFocus}
        placeholder="Write a note. Type @ to mention a teammate."
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        onChange={(e) => {
          onChange(e.target.value)
          setCaret(e.target.selectionStart)
          setIndex(0)
          setDismissed(false)
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (!options.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setIndex((i) => (i + 1) % options.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((i) => (i - 1 + options.length) % options.length)
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault()
            pick(options[index].full_name)
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            setDismissed(true)
          }
        }}
      />
      <div className="mt-1 flex justify-end">
        <VoiceButton getText={() => valueRef.current} setText={(v) => onChange(v.slice(0, 2000))} />
      </div>
      {options.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Teammates" className="absolute z-20 mt-1 w-64 max-w-full overflow-hidden rounded-lg border border-line bg-navy-900 shadow-xl">
          {options.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === index}
              className={`cursor-pointer px-3 py-1.5 text-sm ${i === index ? 'bg-brand/20' : 'hover:bg-white/5'}`}
              onMouseDown={(e) => {
                e.preventDefault() // keep focus in the textarea
                pick(p.full_name)
              }}
            >
              {p.full_name}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function NoteBody({ note }: { note: LeadNote }) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm text-slate-200">
      {splitBody(note.body, note.mentions).map((p, i) =>
        p.mention ? (
          <span key={i} className="rounded bg-brand/20 px-1 text-brand">
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  )
}

/** Notes and comments on one lead. Teammates can be @mentioned and are notified. */
export default function LeadNotes({ leadId }: { leadId: string }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { can } = useAuth()
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [deleting, setDeleting] = useState<LeadNote | null>(null)
  const key = ['notes', leadId]
  const notes = useQuery({ queryKey: key, queryFn: () => notesApi.list(leadId) })
  const team = useQuery({ queryKey: ['team'], queryFn: authApi.team })
  const people = team.data ?? []
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['lead', leadId, 'activity'] })
  }
  const fail = (e: unknown) => toast.error(errorMessage(e, 'Something went wrong. Please try again.'))

  const add = useMutation({
    mutationFn: () => notesApi.add(leadId, draft.trim(), mentionIds(draft, people)),
    onSuccess: () => {
      setDraft('')
      refresh()
    },
    onError: fail,
  })
  const save = useMutation({
    mutationFn: (e: { id: string; text: string }) => notesApi.update(leadId, e.id, { body: e.text.trim(), mentions: mentionIds(e.text, people) }),
    onSuccess: () => {
      setEditing(null)
      refresh()
    },
    onError: fail,
  })
  const pin = useMutation({ mutationFn: (n: LeadNote) => notesApi.update(leadId, n.id, { pinned: !n.pinned }), onSuccess: refresh, onError: fail })
  const remove = useMutation({
    mutationFn: (n: LeadNote) => notesApi.remove(leadId, n.id),
    onSuccess: () => {
      setDeleting(null)
      refresh()
    },
    onError: fail,
  })

  return (
    <Card className="p-5">
      <h2 className="mb-3 text-sm font-semibold text-slate-200">Notes</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.trim()) add.mutate()
        }}
        className="space-y-2"
      >
        <NoteBox value={draft} onChange={setDraft} label="New note" people={people} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">{draft.length}/2000</span>
          <Button type="submit" disabled={!draft.trim() || add.isPending}>
            {add.isPending ? 'Adding…' : 'Add note'}
          </Button>
        </div>
      </form>

      <div className="mt-4">
        {notes.isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : notes.isError ? (
          <p role="alert" className="text-sm text-red-400">
            Could not load notes.
          </p>
        ) : (notes.data ?? []).length === 0 ? (
          <p className="text-sm text-slate-500">No notes yet. Write down what was said, so the whole team knows.</p>
        ) : (
          <ul className="space-y-3">
            {notes.data!.map((n) => (
              <li key={n.id} className={`rounded-lg border p-3 ${n.pinned ? 'border-brand/50 bg-brand/5' : 'border-line'}`}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    <b className="text-slate-200">{n.author_name ?? 'Former teammate'}</b> · {timeAgo(n.created_at)}
                    {n.edited_at && ' · edited'}
                    {n.pinned && <span className="ml-2 text-brand">Pinned</span>}
                  </span>
                  <span className="flex gap-1">
                    {(n.can_edit || can('team.view_work')) && (
                      <button type="button" aria-label={n.pinned ? 'Unpin note' : 'Pin note'} className="rounded p-1 hover:bg-white/10" onClick={() => pin.mutate(n)}>
                        {n.pinned ? <PinOff className="size-4" aria-hidden /> : <Pin className="size-4" aria-hidden />}
                      </button>
                    )}
                    {n.can_edit && (
                      <button type="button" aria-label="Edit note" className="rounded p-1 hover:bg-white/10" onClick={() => setEditing({ id: n.id, text: n.body })}>
                        <Pencil className="size-4" aria-hidden />
                      </button>
                    )}
                    {n.can_delete && (
                      <button type="button" aria-label="Delete note" className="rounded p-1 hover:bg-white/10" onClick={() => setDeleting(n)}>
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    )}
                  </span>
                </div>
                {editing?.id === n.id ? (
                  <div className="space-y-2">
                    <NoteBox value={editing.text} onChange={(text) => setEditing({ id: n.id, text })} label="Note text" people={people} autoFocus />
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                      <Button disabled={!editing.text.trim() || save.isPending} onClick={() => save.mutate(editing)}>
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <NoteBody note={n} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this note?"
        message="This removes the note for everyone."
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </Card>
  )
}