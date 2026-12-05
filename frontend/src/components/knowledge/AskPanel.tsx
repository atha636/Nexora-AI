import { useMutation } from '@tanstack/react-query'
import { FileText, Info, Sparkles, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { inputClass } from '../ui/Field'
import { documentsApi, errorMessage } from '../../lib/api'
import type { AskResponse, Citation, DocumentItem } from '../../lib/types'

const examples = ['What is our refund policy?', 'How long does shipping take?', 'What does the warranty cover?']
const documentExamples = ['Summarize the key points of this document.', 'What dates, amounts or deadlines does it mention?', 'What rules or obligations does it set out?']

const notFoundHint: Record<NonNullable<AskResponse['reason']>, string> = {
  no_sources: 'Nothing in your indexed documents was similar enough to this question.',
  insufficient: 'The passages we found do not contain the answer.',
  ungrounded: 'The AI produced an answer it could not back with a source, so it was discarded.',
}

function where(c: Citation) {
  return c.page_number !== null ? `Page ${c.page_number}` : `Section ${c.chunk_index + 1}`
}

/** Renders the answer as plain text and turns [1] markers into links to the matching source.
 *  The answer comes from an AI reading untrusted documents, so it is never rendered as HTML. */
function AnswerText({ text, prefix }: { text: string; prefix: string }) {
  const parts = text.split(/(\[\d+\])/g)
  return (
    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
      {parts.map((part, i) => {
        const m = /^\[(\d+)\]$/.exec(part)
        return m ? (
          <a
            key={i}
            href={`#${prefix}-${m[1]}`}
            aria-label={`Source ${m[1]}`}
            className="mx-0.5 rounded bg-brand/25 px-1 align-baseline text-xs font-semibold text-brand hover:bg-brand/40"
          >
            {m[1]}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      })}
    </p>
  )
}

interface Turn {
  id: number
  question: string
  data: AskResponse
}
const MAX_TURNS = 5

function Answer({ turn }: { turn: Turn }) {
  const { data } = turn
  const prefix = `source-${turn.id}`
  return (
    <div className="space-y-3" aria-live="polite">
      <p className="text-sm font-medium text-slate-300">{turn.question}</p>
      {data.found ? (
        <div className="rounded-xl border border-brand/30 bg-brand/5 p-4">
          <AnswerText text={data.answer} prefix={prefix} />
        </div>
      ) : (
        <div className="flex gap-3 rounded-xl border border-line bg-navy-900/60 p-4">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden />
          <div>
            <p className="text-sm font-medium text-slate-100">{data.answer}</p>
            {data.reason && <p className="mt-1 text-xs text-slate-500">{notFoundHint[data.reason]}</p>}
            <p className="mt-1 text-xs text-slate-500">Try rephrasing, or upload the document that covers this.</p>
          </div>
        </div>
      )}
      {data.citations.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Sources</h3>
          <ol className="mt-2 space-y-2">
            {data.citations.map((c) => (
              <li key={c.chunk_id} id={`${prefix}-${c.number}`} className="scroll-mt-24 rounded-xl border border-line bg-navy-900/60 p-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="grid h-5 w-5 place-items-center rounded bg-brand/25 font-semibold text-brand">{c.number}</span>
                  <FileText className="h-3.5 w-3.5 text-slate-500" aria-hidden />
                  <span className="font-medium text-slate-200">{c.filename}</span>
                  <span className="text-slate-400">· {where(c)}</span>
                  <span className="ml-auto text-slate-500">{Math.round(c.score * 100)}% match</span>
                </div>
                <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-xs text-slate-400">{c.snippet}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
      {data.model && (
        <p className="text-xs text-slate-600">
          {data.model} · {(data.latency_ms / 1000).toFixed(1)}s
          {data.prompt_tokens !== null && ` · ${data.prompt_tokens + (data.completion_tokens ?? 0)} tokens`}
        </p>
      )}
    </div>
  )
}

/** Ask questions of all documents, or of just one. With one document selected, answers use only that document.
 *  Each question is answered on its own (follow-ups need to restate what they refer to); recent answers stay on screen. */
export default function AskPanel({ disabled, scope = null, onClearScope }: { disabled: boolean; scope?: DocumentItem | null; onClearScope?: () => void }) {
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const nextId = useRef(1)
  const input = useRef<HTMLInputElement>(null)
  const scopeId = scope?.id ?? null

  // A different document is a different conversation.
  useEffect(() => {
    setTurns([])
    if (scopeId) input.current?.focus()
  }, [scopeId])

  const ask = useMutation({
    mutationFn: (q: string) => documentsApi.ask(q, scopeId ?? undefined),
    onSuccess: (data, q) => {
      setTurns((t) => [{ id: nextId.current++, question: q, data }, ...t].slice(0, MAX_TURNS))
      setQuestion('')
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (question.trim().length >= 3 && !ask.isPending) ask.mutate(question.trim())
  }
  const suggestions = scope ? documentExamples : examples

  return (
    <div id="ask-panel" className="scroll-mt-20">
    <Card className="p-5">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-brand" aria-hidden />
        <h2 className="text-sm font-semibold text-slate-200">{scope ? 'Chat with this document' : 'Ask your documents'}</h2>
      </div>
      {scope ? (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-brand/30 bg-brand/5 px-3 py-1.5 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-brand" aria-hidden />
          <span className="min-w-0 flex-1 truncate" title={scope.filename}>
            Only <strong className="font-medium">{scope.filename}</strong>
          </span>
          <button type="button" aria-label="Ask all documents instead" title="Ask all documents instead" onClick={onClearScope} className="rounded p-1 text-slate-400 hover:bg-navy-700 hover:text-white">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : (
        <p className="mt-0.5 text-xs text-slate-500">Answers use only your uploaded documents and always show their sources. If the answer isn’t there, it says so.</p>
      )}

      <form onSubmit={submit} className="mt-4 flex gap-2">
        <input
          ref={input}
          aria-label="Ask a question"
          placeholder={scope ? 'Ask about this document…' : 'e.g. How long do customers have to return a product?'}
          maxLength={500}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className={`${inputClass} flex-1`}
        />
        <Button type="submit" disabled={question.trim().length < 3 || ask.isPending || disabled}>
          {ask.isPending ? 'Thinking…' : 'Ask'}
        </Button>
      </form>

      {turns.length === 0 && !ask.isPending && !ask.isError && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={disabled}
              onClick={() => setQuestion(ex)}
              className="rounded-full border border-line px-3 py-1 text-xs text-slate-400 hover:border-brand/60 hover:text-slate-200 disabled:opacity-40"
            >
              {ex}
            </button>
          ))}
        </div>
      )}
      {disabled && <p className="mt-2 text-xs text-slate-500">Asking becomes available once a document is ready.</p>}

      {ask.isPending && (
        <p className="mt-4 text-sm text-slate-400" role="status">
          {scope ? 'Reading the document and writing an answer…' : 'Searching your documents and writing an answer…'}
        </p>
      )}
      {ask.isError && (
        <p role="alert" className="mt-4 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {errorMessage(ask.error, 'Could not get an answer.')}
        </p>
      )}

      {turns.length > 0 && (
        <div className="mt-4 space-y-6">
          {turns.map((t) => (
            <Answer key={t.id} turn={t} />
          ))}
        </div>
      )}
    </Card>
    </div>
  )
}