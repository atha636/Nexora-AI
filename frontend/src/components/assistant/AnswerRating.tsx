import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { errorMessage, qualityApi } from '../../lib/api'
import type { AnswerFeedbackItem, FeedbackRating } from '../../lib/types'

const btn = 'inline-flex items-center rounded-md p-1.5 transition hover:bg-navy-700'
const idle = 'text-slate-500 hover:text-slate-200'

/** Thumbs up / down under an answer. A thumbs-down offers an optional reason. Clicking the same thumb again clears it. */
export default function AnswerRating({ conversationId, messageId, onToast }: { conversationId: string; messageId: string; onToast: (msg: string, kind: 'success' | 'error') => void }) {
  const qc = useQueryClient()
  const key = ['feedback', conversationId]
  const list = useQuery({ queryKey: key, queryFn: () => qualityApi.feedback(conversationId), staleTime: 60_000 })
  const mine = list.data?.find((f) => f.message_id === messageId)
  const [reason, setReason] = useState('')
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    if (!mine || mine.rating !== 'down') setAsking(false)
  }, [mine])

  const put = (items: AnswerFeedbackItem[] | undefined, next: AnswerFeedbackItem | null) => [
    ...(items ?? []).filter((f) => f.message_id !== messageId),
    ...(next ? [next] : []),
  ]
  const rate = useMutation({
    mutationFn: ({ rating, why }: { rating: FeedbackRating; why?: string }) => qualityApi.rate(messageId, rating, why),
    onSuccess: (saved) => qc.setQueryData<AnswerFeedbackItem[]>(key, (old) => put(old, saved)),
    onError: (e) => onToast(errorMessage(e, 'Could not save your feedback.'), 'error'),
  })
  const clear = useMutation({
    mutationFn: () => qualityApi.clear(messageId),
    onSuccess: () => {
      qc.setQueryData<AnswerFeedbackItem[]>(key, (old) => put(old, null))
      setAsking(false)
    },
    onError: (e) => onToast(errorMessage(e, 'Could not remove your feedback.'), 'error'),
  })
  const busy = rate.isPending || clear.isPending

  function click(rating: FeedbackRating) {
    if (mine?.rating === rating) return clear.mutate()
    rate.mutate({ rating })
    if (rating === 'down') {
      setReason('')
      setAsking(true)
    } else setAsking(false)
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" className={`${btn} ${mine?.rating === 'up' ? 'text-emerald-400' : idle}`} aria-label="Good answer" aria-pressed={mine?.rating === 'up'} disabled={busy || list.isLoading} onClick={() => click('up')}>
        <ThumbsUp className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button type="button" className={`${btn} ${mine?.rating === 'down' ? 'text-red-400' : idle}`} aria-label="Bad answer" aria-pressed={mine?.rating === 'down'} disabled={busy || list.isLoading} onClick={() => click('down')}>
        <ThumbsDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      {asking && mine?.rating === 'down' && (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            rate.mutate({ rating: 'down', why: reason }, { onSuccess: () => setAsking(false) })
          }}
        >
          <input
            aria-label="What was wrong? (optional)"
            placeholder="What was wrong? (optional)"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-48 rounded-md border border-line bg-navy-950 px-2 py-1 text-xs text-slate-200 outline-none focus:border-electric sm:w-64"
          />
          <button type="submit" disabled={busy || !reason.trim()} className="rounded-md px-2 py-1 text-xs text-slate-300 hover:bg-navy-700 disabled:opacity-40">
            Send
          </button>
        </form>
      )}
      {mine?.rating === 'down' && !asking && mine.reason && <span className="px-1 text-xs text-slate-600">Thanks, noted.</span>}
    </div>
  )
}