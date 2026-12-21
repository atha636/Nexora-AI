import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], removed: [] as string[], shared: [] as unknown[], role: 'employee', fail: false }))
const pin = (o: Record<string, unknown> = {}) => ({
  id: 'p1', title: 'Revenue by city', shared: false, mine: true, owner_name: 'Me', query: {}, error: null, created_at: '2026-12-01T00:00:00Z',
  result: { metric_label: 'Revenue' }, ...o,
})
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f?: string) => f ?? 'error',
  pinnedApi: {
    list: async () => { if (st.fail) throw new Error('down'); return st.rows },
    remove: async (id: string) => { st.removed.push(id); st.rows = st.rows.filter((r) => r.id !== id) },
    update: async (id: string, b: unknown) => { st.shared.push([id, b]); return pin() },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ can: (r: string) => canFor(st.role)(r) }) }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))
vi.mock('../analytics/AnalyticsResultView', () => ({ default: ({ compact }: { compact?: boolean }) => <div>chart {compact ? 'compact' : 'full'}</div> }))

import PinnedCharts from './PinnedCharts'
import { canFor } from '../../test/permissions'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PinnedCharts />
    </QueryClientProvider>,
  )

beforeEach(() => {
  st.rows = []
  st.removed = []
  st.shared = []
  st.role = 'employee'
  st.fail = false
})

describe('PinnedCharts', () => {
  it('shows nothing when no chart is pinned, or when loading fails', async () => {
    const { container, unmount } = setup()
    await waitFor(() => expect(container.querySelector('[class*="animate"]')).toBeNull())
    expect(screen.queryByLabelText('Pinned charts')).toBeNull()
    unmount()
    st.fail = true
    setup()
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByLabelText('Pinned charts')).toBeNull()
  })

  it('shows each pinned chart as a compact card and unpins on request', async () => {
    const user = userEvent.setup()
    st.rows = [pin()]
    setup()
    expect(await screen.findByText('Revenue by city')).toBeInTheDocument()
    expect(screen.getByText('chart compact')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Unpin Revenue by city' }))
    await waitFor(() => expect(st.removed).toEqual(['p1']))
  })

  it('shows a chart error instead of breaking the dashboard', async () => {
    st.rows = [pin({ result: null, error: 'No longer valid' })]
    setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('No longer valid')
  })

  it('lets people unpin only their own, and managers anyone’s', async () => {
    st.rows = [pin({ mine: false, shared: true, owner_name: 'Priya' })]
    const { unmount } = setup()
    expect(await screen.findByText('Team')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Unpin/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull()
    unmount()
    st.role = 'manager'
    setup()
    expect(await screen.findByRole('button', { name: /Unpin/ })).toBeInTheDocument()
  })

  it('lets a manager share their own chart with the team', async () => {
    const user = userEvent.setup()
    st.role = 'manager'
    st.rows = [pin()]
    setup()
    await user.click(await screen.findByRole('button', { name: 'Share' }))
    await waitFor(() => expect(st.shared).toEqual([['p1', { shared: true }]]))
  })
})