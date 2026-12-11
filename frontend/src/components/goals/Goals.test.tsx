import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ goals: [] as Record<string, unknown>[], role: 'manager', created: [] as unknown[], updated: [] as unknown[], removed: [] as string[], months: [] as (string | undefined)[], fail: false }))
const goal = (o: Record<string, unknown> = {}) => ({
  id: 'g1', month: '2026-12', metric: 'revenue', target: 100000, salesperson_id: null, salesperson_name: null, actual: 40000, pct: 40,
  remaining: 60000, status: 'behind', expected_by_now: 55000, projected: 80000, days_left: 12, can_edit: st.role === 'manager', ...o,
})
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f: string) => f,
  authApi: { team: async () => [{ id: 'e1', full_name: 'Eve Adams', email: 'e@x.com', role: 'employee' }] },
  goalsApi: {
    list: async (m?: string) => {
      st.months.push(m)
      if (st.fail) throw new Error('x')
      return st.goals
    },
    create: async (b: unknown) => {
      st.created.push(b)
      return goal()
    },
    update: async (id: string, t: number) => {
      st.updated.push([id, t])
      return goal()
    },
    remove: async (id: string) => {
      st.removed.push(id)
    },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ can: (r: string) => canFor(st.role)(r) }) }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))
vi.mock('../../lib/goals', async (orig) => ({ ...(await orig<typeof import('../../lib/goals')>()), currentMonth: () => '2026-12' }))

import GoalsCard from '../dashboard/GoalsCard'
import Goals from '../../pages/Goals'
import { canFor } from '../../test/permissions'

const wrap = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  )

beforeEach(() => {
  st.goals = []
  st.role = 'manager'
  st.created = []
  st.updated = []
  st.removed = []
  st.months = []
  st.fail = false
})

describe('Goals page', () => {
  it('invites a manager to set the first goal', async () => {
    wrap(<Goals />)
    expect(await screen.findByText(/No goals for .* yet/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Set a goal' }).length).toBeGreaterThan(0)
  })

  it('tells an employee there are no goals, without a set button', async () => {
    st.role = 'employee'
    wrap(<Goals />)
    expect(await screen.findByText(/No goals were set/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set a goal' })).toBeNull()
  })

  it('shows team and individual goals with progress and a plain sentence', async () => {
    st.goals = [goal(), goal({ id: 'g2', salesperson_id: 'e1', salesperson_name: 'Eve Adams', status: 'achieved', pct: 125, actual: 125000, target: 100000, remaining: 0 })]
    wrap(<Goals />)
    expect(await screen.findByText('Whole team')).toBeInTheDocument()
    expect(screen.getByText('Behind pace')).toBeInTheDocument()
    expect(screen.getByText('Goal reached')).toBeInTheDocument()
    expect(screen.getByText('25% over target.')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Whole team Revenue goal' })).toHaveAttribute('aria-valuenow', '40')
    expect(screen.getByRole('progressbar', { name: 'Eve Adams Revenue goal' })).toHaveAttribute('aria-valuenow', '100') // the bar stops at 100
    expect(screen.getByText(/At this pace you would finish near/)).toBeInTheDocument()
  })

  it('creates a goal for the month on screen', async () => {
    wrap(<Goals />)
    await userEvent.click((await screen.findAllByRole('button', { name: 'Set a goal' }))[0])
    await userEvent.selectOptions(screen.getByLabelText('For'), 'e1')
    await userEvent.type(screen.getByLabelText('Target (₹)'), '250000')
    await userEvent.click(screen.getByRole('button', { name: 'Save goal' }))
    await waitFor(() => expect(st.created).toEqual([{ month: '2026-12', metric: 'revenue', target: 250000, salesperson_id: 'e1' }]))
  })

  it('rejects an empty or zero target before calling the server', async () => {
    wrap(<Goals />)
    await userEvent.click((await screen.findAllByRole('button', { name: 'Set a goal' }))[0])
    await userEvent.type(screen.getByLabelText('Target (₹)'), '0')
    await userEvent.click(screen.getByRole('button', { name: 'Save goal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('greater than 0')
    expect(st.created).toEqual([])
  })

  it('edits a target and removes a goal after confirming', async () => {
    st.goals = [goal()]
    wrap(<Goals />)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit goal for Whole team' }))
    const field = screen.getByLabelText('Target (₹)')
    await userEvent.clear(field)
    await userEvent.type(field, '150000')
    await userEvent.click(screen.getByRole('button', { name: 'Save goal' }))
    await waitFor(() => expect(st.updated).toEqual([['g1', 150000]]))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete goal for Whole team' }))
    expect(st.removed).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(st.removed).toEqual(['g1']))
  })

  it('hides edit and delete from employees', async () => {
    st.role = 'employee'
    st.goals = [goal()]
    wrap(<Goals />)
    await screen.findByText('Whole team')
    expect(screen.queryByRole('button', { name: /Edit goal/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete goal/ })).toBeNull()
  })

  it('moves between months and cannot set goals in the past', async () => {
    wrap(<Goals />)
    await screen.findByText(/No goals for/)
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await waitFor(() => expect(st.months).toContain('2026-11'))
    expect(await screen.findByText(/No goals were set for/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set a goal' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Back to this month' }))
    expect(await screen.findByText(/No goals for/)).toBeInTheDocument()
  })

  it('shows an error with retry', async () => {
    st.fail = true
    wrap(<Goals />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load goals.')
  })
})

describe('GoalsCard on the dashboard', () => {
  it('shows nothing when no team goal is set', async () => {
    st.goals = [goal({ salesperson_id: 'e1', salesperson_name: 'Eve' })]
    const { container } = wrap(<GoalsCard />)
    await waitFor(() => expect(st.months.length).toBeGreaterThan(0))
    await waitFor(() => expect(container.querySelector('[aria-busy]')).toBeNull())
    expect(screen.queryByText("This month's goals")).toBeNull()
  })
  it('shows team goals with a link to the page', async () => {
    st.goals = [goal(), goal({ id: 'g3', metric: 'deals', target: 10, actual: 4, pct: 40, remaining: 6 })]
    wrap(<GoalsCard />)
    expect(await screen.findByText("This month's goals")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See all goals' })).toHaveAttribute('href', '/goals')
    expect(screen.getByText('Deals closed')).toBeInTheDocument()
    expect(screen.getByText('6 deals to go with 12 days left.')).toBeInTheDocument()
  })
})