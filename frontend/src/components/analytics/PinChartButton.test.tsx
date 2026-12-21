import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ pinned: [] as Record<string, unknown>[], role: 'employee', fail: false }))
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f?: string) => f ?? 'error',
  pinnedApi: {
    pin: async (b: Record<string, unknown>) => {
      if (st.fail) throw new Error('nope')
      st.pinned.push(b)
      return {}
    },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ can: (r: string) => canFor(st.role)(r) }) }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import PinChartButton, { defaultTitle } from './PinChartButton'
import { canFor } from '../../test/permissions'
import type { AnalyticsResult } from '../../lib/types'

const result = {
  metric: 'revenue', metric_label: 'Revenue', unit: 'currency', group_by: 'city', group_label: 'City',
  period: { label: 'Last 12 months', start: null, end: null }, previous_period: null, filters: {}, total: 0, previous_total: null,
  rows: [], total_groups: 0, truncated: false, notes: [], chart: null, query: { metric: 'revenue', group_by: 'city', period: 'last_12_months' },
} as AnalyticsResult

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PinChartButton result={result} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  st.pinned = []
  st.role = 'employee'
  st.fail = false
})

describe('PinChartButton', () => {
  it('suggests a readable title', () => {
    expect(defaultTitle(result)).toBe('Revenue by city · Last 12 months')
    expect(defaultTitle({ ...result, metric_label: 'x'.repeat(200) }).length).toBe(80)
  })

  it('pins the question (not the numbers) with the chosen title', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: /Pin to dashboard/ }))
    const title = screen.getByLabelText('Chart title')
    await user.clear(title)
    await user.type(title, 'City revenue')
    await user.click(screen.getByRole('button', { name: 'Pin' }))
    await waitFor(() => expect(st.pinned).toHaveLength(1))
    expect(st.pinned[0]).toEqual({ title: 'City revenue', query: result.query, shared: false })
    expect(await screen.findByText(/Pinned/)).toBeInTheDocument()
  })

  it('only offers team sharing to managers', async () => {
    const user = userEvent.setup()
    const { unmount } = setup()
    await user.click(screen.getByRole('button', { name: /Pin to dashboard/ }))
    expect(screen.queryByLabelText(/whole team/)).toBeNull()
    unmount()
    st.role = 'manager'
    setup()
    await user.click(screen.getByRole('button', { name: /Pin to dashboard/ }))
    await user.click(screen.getByLabelText(/whole team/))
    await user.click(screen.getByRole('button', { name: 'Pin' }))
    await waitFor(() => expect(st.pinned[0]).toMatchObject({ shared: true }))
  })

  it('does not pin an empty title, and stays open when pinning fails', async () => {
    const user = userEvent.setup()
    st.fail = true
    setup()
    await user.click(screen.getByRole('button', { name: /Pin to dashboard/ }))
    await user.clear(screen.getByLabelText('Chart title'))
    expect(screen.getByRole('button', { name: 'Pin' })).toBeDisabled()
    await user.type(screen.getByLabelText('Chart title'), 'x')
    await user.click(screen.getByRole('button', { name: 'Pin' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pin' })).toBeEnabled())
    expect(screen.queryByText(/Pinned ✓/)).toBeNull()
  })
})