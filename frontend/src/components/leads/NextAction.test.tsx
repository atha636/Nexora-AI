import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import LeadScoreCard from './LeadScoreCard'
import { scoringApi } from '../../lib/api'

vi.mock('../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../lib/api')>()), scoringApi: { lead: vi.fn() } }))

const base = { lead_id: 'l1', score: 55, band: 'warm', reasons: [{ label: 'Starting score', points: 20 }] }

function show(onAction = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LeadScoreCard leadId="l1" onAction={onAction} />
    </QueryClientProvider>,
  )
  return onAction
}

describe('next best action', () => {
  it('shows the suggestion and lets an email action open the drafter', async () => {
    vi.mocked(scoringApi.lead).mockResolvedValue({ ...base, next_action: { kind: 'email', title: 'Make first contact', detail: 'Never contacted.', urgency: 'high' } } as never)
    const onAction = show()
    expect(await screen.findByText('Make first contact')).toBeInTheDocument()
    expect(screen.getByText(/do this soon/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Draft an email/ }))
    expect(onAction).toHaveBeenCalledWith('email')
  })

  it('shows guidance without a button for other actions, and nothing for closed leads', async () => {
    vi.mocked(scoringApi.lead).mockResolvedValue({ ...base, next_action: { kind: 'task', title: 'Plan a follow-up', detail: 'Add a task.', urgency: 'low' } } as never)
    show()
    expect(await screen.findByText('Plan a follow-up')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Draft an email/ })).not.toBeInTheDocument()
  })

  it('hides the box for a closed lead', async () => {
    vi.mocked(scoringApi.lead).mockResolvedValue({ ...base, band: 'closed', score: 0, next_action: null } as never)
    show()
    expect(await screen.findByText(/this lead is closed/)).toBeInTheDocument()
    expect(screen.queryByText(/Next best action/)).not.toBeInTheDocument()
  })
})