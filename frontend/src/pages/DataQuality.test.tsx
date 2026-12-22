import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  role: 'manager',
  previews: [] as unknown[],
  merges: [] as unknown[],
  previewFails: false,
  groups: [] as Record<string, unknown>[],
}))
const lead = (id: string, name: string, o: Record<string, unknown> = {}) => ({
  id, name, email: null, phone: null, company: null, city: null, status: 'new', created_at: '2026-01-01T00:00:00Z', completeness: 2, ...o,
})
vi.mock('../lib/api', () => ({
  errorMessage: (_e: unknown, f?: string) => f ?? 'error',
  dataQualityApi: {
    summary: async () => ({
      total_leads: 10, clean_leads: 4, score_pct: 40, duplicate_groups: st.groups.length, duplicate_leads: 2, scanned_limit_hit: false,
      issue_counts: { no_contact: 2, bad_email: 0 }, issue_labels: { no_contact: 'No email or phone', bad_email: 'Email looks wrong' },
    }),
    duplicates: async () => ({ items: st.groups, total: st.groups.length }),
    issues: async (kind: string) => ({
      items: kind === 'no_contact' ? [{ id: 'x1', name: 'Ghost Lead', email: null, phone: null, issues: ['no_contact'] }] : [],
      total: kind === 'no_contact' ? 1 : 0,
    }),
    preview: async (keep: string, merge: string[]) => {
      st.previews.push([keep, merge])
      if (st.previewFails) throw new Error('nope')
      return {
        keep_id: keep, keep_name: 'Asha Rao', merging: ['Asha R'], fills: { phone: '9876543210' }, fill_sources: { phone: 'Asha R' },
        conflicts: [{ field: 'city', kept: 'Delhi', dropped: 'Mumbai', from: 'Asha R' }], custom_fills: [], last_contacted_changes: false, moves: { tasks: 2, lead_notes: 1 },
      }
    },
    merge: async (keep: string, merge: string[]) => {
      st.merges.push([keep, merge])
      return { keep_id: keep, merged: merge.length, moved: {} }
    },
  },
}))
vi.mock('../lib/auth', () => ({ useAuth: () => ({ can: (r: string) => canFor(st.role)(r) }) }))
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import DataQuality from './DataQuality'
import { canFor } from '../test/permissions'

const group = () => ({
  id: 'g1', confidence: 'high', reasons: ['Same email'], suggested_keep_id: 'a', hidden_members: 0,
  leads: [lead('a', 'Asha Rao', { email: 'a@x.com', completeness: 5 }), lead('b', 'Asha R', { email: 'a@x.com' })],
})
const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <DataQuality />
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  st.role = 'manager'
  st.previews = []
  st.merges = []
  st.previewFails = false
  st.groups = [group()]
})

describe('DataQuality page', () => {
  it('shows the score and the duplicate groups', async () => {
    setup()
    expect(await screen.findByText('40%')).toBeInTheDocument()
    expect(screen.getByText('4 of 10 leads have no problems')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Complete records' })).toHaveAttribute('aria-valuenow', '40')
    expect(await screen.findByText('Very likely the same')).toBeInTheDocument()
    expect(screen.getByText(/suggested to keep/)).toBeInTheDocument()
  })

  it('shows an empty state when there are no duplicates', async () => {
    st.groups = []
    setup()
    expect(await screen.findByText(/No duplicates found/)).toBeInTheDocument()
  })

  it('previews first, and only the confirm button merges', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('button', { name: /Review merge \(2\)/ }))
    expect(await screen.findByText(/Filled in from the removed leads/)).toBeInTheDocument()
    expect(screen.getByText('9876543210')).toBeInTheDocument()
    expect(screen.getByText(/the kept lead’s value stays/)).toBeInTheDocument()
    expect(screen.getByText('2 tasks, 1 note')).toBeInTheDocument()
    expect(st.previews).toEqual([['a', ['b']]])
    expect(st.merges).toHaveLength(0) // reviewing changes nothing
    await user.click(screen.getByRole('button', { name: 'Merge 2 leads' }))
    await waitFor(() => expect(st.merges).toEqual([['a', ['b']]]))
  })

  it('lets the person pick a different lead to keep or leave one out', async () => {
    const user = userEvent.setup()
    st.groups = [{ ...group(), leads: [...group().leads, lead('c', 'A. Rao', { email: 'a@x.com' })] }]
    setup()
    await user.click(await screen.findByRole('radio', { name: 'Keep Asha R' }))
    await user.click(screen.getByRole('checkbox', { name: 'Merge A. Rao' })) // leave this one alone
    await user.click(screen.getByRole('button', { name: /Review merge \(2\)/ }))
    await waitFor(() => expect(st.previews).toEqual([['b', ['a']]]))
  })

  it('cannot start a merge with nothing to merge', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Merge Asha R' }))
    expect(screen.getByRole('button', { name: /Review merge/ })).toBeDisabled()
  })

  it('shows an error and no confirm button when the preview fails', async () => {
    const user = userEvent.setup()
    st.previewFails = true
    setup()
    await user.click(await screen.findByRole('button', { name: /Review merge/ }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Merge \d/ })).toBeNull()
  })

  it('lets people without delete permission look but not merge', async () => {
    st.role = 'employee'
    setup()
    expect(await screen.findByText('Very likely the same')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Review merge/ })).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByText(/Merging needs permission/)).toBeInTheDocument()
  })

  it('lists leads with a missing or wrong detail', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('tab', { name: /Missing or wrong details/ }))
    expect(await screen.findByText('Ghost Lead')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Email looks wrong \(0\)/ }))
    expect(await screen.findByText(/None of your leads have this problem/)).toBeInTheDocument()
    expect(within(screen.getByRole('tablist')).getAllByRole('tab')).toHaveLength(2)
  })
})