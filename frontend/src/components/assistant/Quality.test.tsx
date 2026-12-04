import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  feedback: [] as { message_id: string; rating: string; reason: string | null }[],
  rated: [] as unknown[],
  cleared: [] as string[],
  fail: false,
  overview: null as unknown,
  days: [] as number[],
}))
vi.mock('recharts', async (orig) => {
  const m = await orig<typeof import('recharts')>()
  return { ...m, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => <div>{children}</div> }
})
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f: string) => f,
  qualityApi: {
    feedback: async () => st.feedback,
    rate: async (id: string, rating: string, reason?: string) => {
      if (st.fail) throw new Error('x')
      st.rated.push([id, rating, reason])
      return { message_id: id, rating, reason: reason ?? null }
    },
    clear: async (id: string) => {
      st.cleared.push(id)
    },
    overview: async (d: number) => {
      st.days.push(d)
      if (st.fail) throw new Error('x')
      return st.overview
    },
  },
}))

import AnswerRating from './AnswerRating'
import AIQuality from '../../pages/AIQuality'

const wrap = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  )
const overview = (o: Record<string, unknown> = {}) => ({
  days: 30, runs: 12, success_rate: 0.9167, p50_ms: 1200, p95_ms: 4500, avg_tool_calls: 1.5, avg_tokens: 800, up: 6, down: 2, satisfaction: 0.75,
  feedback_coverage: 0.5, daily: [{ day: '2026-12-01', runs: 12, failed: 1, up: 6, down: 2 }],
  tools: [{ tool: 'search_leads', calls: 10, errors: 3, blocked: 1, reliability: 0.7, avg_ms: 90 }],
  failure_reasons: [{ reason: 'The model took too long.', count: 1 }],
  needs_attention: [{ feedback_id: 'f1', trace_id: 'abcdef1234567890', user_name: 'Eve', reason: 'Missed two leads', created_at: '2026-12-01T10:00:00Z' }], ...o,
})

beforeEach(() => {
  st.feedback = []
  st.rated = []
  st.cleared = []
  st.fail = false
  st.days = []
  st.overview = overview()
})

describe('AnswerRating', () => {
  const props = { conversationId: 'c1', messageId: 'm1', onToast: vi.fn() }

  it('saves a thumbs up and shows it pressed', async () => {
    const user = userEvent.setup()
    wrap(<AnswerRating {...props} />)
    await user.click(await screen.findByRole('button', { name: 'Good answer' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Good answer' })).toHaveAttribute('aria-pressed', 'true'))
    expect(st.rated).toEqual([['m1', 'up', undefined]])
  })

  it('asks why after a thumbs down and sends the reason', async () => {
    const user = userEvent.setup()
    wrap(<AnswerRating {...props} />)
    await user.click(await screen.findByRole('button', { name: 'Bad answer' }))
    await user.type(await screen.findByLabelText(/What was wrong/), 'Wrong city')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(st.rated).toContainEqual(['m1', 'down', 'Wrong city']))
    expect(screen.queryByLabelText(/What was wrong/)).toBeNull()
  })

  it('clears the rating when the same thumb is clicked again', async () => {
    const user = userEvent.setup()
    st.feedback = [{ message_id: 'm1', rating: 'up', reason: null }]
    wrap(<AnswerRating {...props} />)
    const up = await screen.findByRole('button', { name: 'Good answer' })
    await waitFor(() => expect(up).toHaveAttribute('aria-pressed', 'true'))
    await user.click(up)
    await waitFor(() => expect(st.cleared).toEqual(['m1']))
    await waitFor(() => expect(up).toHaveAttribute('aria-pressed', 'false'))
  })

  it('only reflects its own message', async () => {
    st.feedback = [{ message_id: 'other', rating: 'down', reason: null }]
    wrap(<AnswerRating {...props} />)
    const up = await screen.findByRole('button', { name: 'Good answer' })
    expect(up).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Bad answer' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('tells the user when saving fails', async () => {
    const user = userEvent.setup()
    const onToast = vi.fn()
    st.fail = true
    wrap(<AnswerRating {...props} onToast={onToast} />)
    await user.click(await screen.findByRole('button', { name: 'Good answer' }))
    await waitFor(() => expect(onToast).toHaveBeenCalledWith('Could not save your feedback.', 'error'))
  })
})

describe('AIQuality page', () => {
  it('shows the figures, weakest tool and the reason for a bad rating', async () => {
    wrap(<AIQuality />)
    expect(await screen.findByText('91.7%')).toBeInTheDocument()
    expect(screen.getByText('75%')).toBeInTheDocument()
    expect(screen.getByText(/6 up · 2 down · 50% of answers rated/)).toBeInTheDocument()
    expect(screen.getByText('search_leads')).toBeInTheDocument()
    expect(screen.getByText('70.0%')).toBeInTheDocument()
    expect(screen.getByText(/1 blocked/)).toBeInTheDocument()
    expect(screen.getByText('The model took too long.')).toBeInTheDocument()
    expect(screen.getByText('Missed two leads')).toBeInTheDocument()
    expect(screen.getByText('abcdef12')).toBeInTheDocument()
  })

  it('changes the time range', async () => {
    const user = userEvent.setup()
    wrap(<AIQuality />)
    await screen.findByText('91.7%')
    await user.click(screen.getByRole('button', { name: '7 days' }))
    await waitFor(() => expect(st.days).toContain(7))
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows an empty state when nothing has happened', async () => {
    st.overview = overview({ runs: 0, up: 0, down: 0, daily: [], tools: [], failure_reasons: [], needs_attention: [] })
    wrap(<AIQuality />)
    expect(await screen.findByText(/No assistant activity/)).toBeInTheDocument()
  })

  it('shows dashes instead of NaN when there are no ratings yet', async () => {
    st.overview = overview({ up: 0, down: 0, satisfaction: null, feedback_coverage: null, needs_attention: [], failure_reasons: [] })
    wrap(<AIQuality />)
    expect(await screen.findByText('No ratings yet')).toBeInTheDocument()
    expect(screen.queryByText(/NaN/)).toBeNull()
    expect(screen.getByText('No bad ratings in this period.')).toBeInTheDocument()
  })

  it('shows an error', async () => {
    st.fail = true
    wrap(<AIQuality />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load AI quality.')
  })
})