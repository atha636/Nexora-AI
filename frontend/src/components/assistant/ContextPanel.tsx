import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { agentApi, errorMessage } from '../../lib/api'
import { Modal } from '../ui/Modal'
import { Skeleton } from '../ui/Card'
import { inputClass } from '../ui/Field'

function Facts({ title, rows }: { title: string; rows: { label: string; value: string }[] }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <dl className="divide-y divide-line/60 rounded-lg border border-line">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-3 px-3 py-1.5 text-sm">
            <dt className="text-slate-400">{r.label}</dt>
            <dd className="text-right font-medium text-slate-100">{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Shows exactly what the assistant is given about you, and lets you manage what it remembers. */
export default function ContextPanel({
  open,
  onClose,
  conversationId,
  leadId,
  onDetachLead,
}: {
  open: boolean
  onClose: () => void
  conversationId: string | null
  leadId: string | null
  onDetachLead: () => void
}) {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const info = useQuery({
    queryKey: ['agent-context', conversationId, leadId],
    queryFn: () => agentApi.context(conversationId, leadId),
    enabled: open,
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['agent-context'] })
  const add = useMutation({
    mutationFn: (t: string) => agentApi.addMemory(t),
    onSuccess: () => {
      setText('')
      setError(null)
      refresh()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const remove = useMutation({ mutationFn: (id: string) => agentApi.removeMemory(id), onSuccess: refresh, onError: (e) => setError(errorMessage(e)) })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim().length >= 2) add.mutate(text.trim())
  }
  const d = open ? info.data : undefined

  return (
    <Modal open={open} title="What the assistant knows" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-xs text-slate-400">
          This is everything the assistant is given about you, taken fresh from your company data each time you send a message. It only includes leads you are allowed to see.
        </p>
        {info.isLoading && <Skeleton className="h-40 w-full" />}
        {info.isError && <p role="alert" className="text-sm text-red-300">Could not load this. Please try again.</p>}
        {d && (
          <>
            <Facts title="You" rows={d.profile} />
            <Facts title="Company right now" rows={d.snapshot} />

            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Attached lead</h3>
              {d.focus ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">{d.focus.name}</span>
                    <span className="text-slate-400">
                      {' '}
                      · {d.focus.city ?? 'no city'} · {d.focus.priority} · {d.focus.status}
                    </span>
                  </span>
                  <button type="button" onClick={onDetachLead} className="text-xs text-electric hover:underline">
                    Remove
                  </button>
                </div>
              ) : (
                <p className="text-sm text-slate-500">None. Open a lead and choose “Ask AI” to attach it.</p>
              )}
            </section>

            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">This conversation</h3>
              <p className="text-sm text-slate-400">
                {d.earlier_messages_summarised
                  ? 'The latest 12 messages are sent in full. Older ones are kept as a short summary so nothing is forgotten.'
                  : 'The whole conversation is sent in full.'}
              </p>
            </section>

            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Things it remembers about you ({d.memories.length}/{d.max_memories})
              </h3>
              {d.memories.length === 0 ? (
                <p className="mb-2 text-sm text-slate-500">Nothing yet. Add a preference, for example “Reply briefly” or “My focus city is Pune”.</p>
              ) : (
                <ul className="mb-2 divide-y divide-line/60 rounded-lg border border-line">
                  {d.memories.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
                      <span>{m.text}</span>
                      <button
                        type="button"
                        aria-label={`Forget: ${m.text}`}
                        onClick={() => remove.mutate(m.id)}
                        className="rounded p-1 text-slate-500 hover:text-red-300"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={submit} className="flex gap-2">
                <input
                  aria-label="Add something for the assistant to remember"
                  className={inputClass}
                  maxLength={200}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Add a preference…"
                />
                <button
                  type="submit"
                  disabled={text.trim().length < 2 || add.isPending}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand px-3 text-sm font-medium text-black hover:bg-electric disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Add
                </button>
              </form>
              {error && (
                <p role="alert" className="mt-1.5 text-xs text-red-300">
                  {error}
                </p>
              )}
              <p className="mt-1.5 text-xs text-slate-500">Only you can add or remove these. The assistant never changes them on its own.</p>
            </section>
          </>
        )}
      </div>
    </Modal>
  )
}
