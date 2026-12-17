import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Info, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { agentApi } from '../../lib/api'
import type { TrustReport } from '../../lib/types'
import { Skeleton } from '../ui/Card'
import { Modal } from '../ui/Modal'

const LEVEL: Record<TrustReport['level'], { label: string; tone: string; note: string }> = {
  high: { label: 'High', tone: 'text-emerald-300 border-emerald-400/40 bg-emerald-400/10', note: 'Built from your data and every figure checked out.' },
  medium: { label: 'Check one thing', tone: 'text-amber-300 border-amber-400/40 bg-amber-400/10', note: 'Mostly backed by your data. Review the point below.' },
  low: { label: 'Double-check', tone: 'text-red-300 border-red-400/40 bg-red-400/10', note: 'Several things could not be verified. Do not rely on this without checking.' },
  none: { label: 'No data used', tone: 'text-slate-300 border-line bg-white/5', note: 'This answer did not need your data.' },
}

function Icon({ status }: { status: 'ok' | 'warn' | 'info' }) {
  if (status === 'ok') return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-label="Passed" />
  if (status === 'warn') return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-label="Needs a look" />
  return <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-label="Note" />
}

function Report({ messageId }: { messageId: string }) {
  const q = useQuery({ queryKey: ['trust', messageId], queryFn: () => agentApi.trust(messageId), staleTime: Infinity })
  if (q.isLoading) return <Skeleton className="h-40 w-full" />
  if (q.isError || !q.data) return <p role="alert" className="text-sm text-red-300">Could not load the details. Please try again.</p>
  const t = q.data
  const level = LEVEL[t.level]
  return (
    <div className="space-y-4">
      <div className={`rounded-lg border px-3 py-2 ${level.tone}`}>
        <p className="text-sm font-semibold">Confidence: {level.label}</p>
        <p className="text-xs opacity-90">{level.note}</p>
      </div>

      <section>
        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Automatic checks</h3>
        <ul className="space-y-1.5">
          {t.checks.map((c) => (
            <li key={c.key} className="flex gap-2 text-sm text-slate-200">
              <Icon status={c.status} />
              <span>{c.text}</span>
            </li>
          ))}
        </ul>
      </section>

      {t.tools.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Data used</h3>
          <ul className="divide-y divide-line/60 rounded-lg border border-line">
            {t.tools.map((x, i) => (
              <li key={i} className="px-3 py-2 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{x.name.replace(/_/g, ' ')}</span>
                  <span className={x.status === 'ok' ? 'text-xs text-emerald-400' : 'text-xs text-red-300'}>{x.status} · {x.duration_ms} ms</span>
                </div>
                {Object.keys(x.arguments).length > 0 && (
                  <p className="mt-0.5 break-words text-xs text-slate-400">
                    Filters: {Object.entries(x.arguments).map(([k, v]) => `${k.replace(/_/g, ' ')} = ${String(v)}`).join(', ')}
                  </p>
                )}
                {(x.summary || x.error) && <p className="mt-0.5 text-xs text-slate-400">{x.error ?? x.summary}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.sources.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Documents</h3>
          <ul className="space-y-1 text-sm text-slate-300">
            {t.sources.map((s, i) => (
              <li key={i}>
                {s.document_title ?? s.title ?? `Passage ${s.number ?? i + 1}`}
                {s.page ? `, page ${s.page}` : ''} <span className="text-xs text-slate-500">{s.cited ? '(cited)' : '(not cited)'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-slate-500">
        {[t.model && `Model: ${t.model}`, t.duration_ms != null && `${(t.duration_ms / 1000).toFixed(1)} s`, t.completion_tokens != null && `${(t.prompt_tokens ?? 0) + t.completion_tokens} tokens`, t.trace_id && `Trace ${t.trace_id}`]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="text-xs text-slate-500">These checks are automatic and rule-based. They help you decide what to verify; they are not a guarantee.</p>
    </div>
  )
}

/** A small "How reliable is this?" button under an answer that opens the evidence behind it. */
export default function TrustButton({ messageId }: { messageId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-400 transition hover:bg-white/5 hover:text-slate-200"
      >
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> How reliable?
      </button>
      <Modal open={open} title="How reliable is this answer?" onClose={() => setOpen(false)}>
        {open && <Report messageId={messageId} />}
      </Modal>
    </>
  )
}