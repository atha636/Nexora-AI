import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  calls: [] as unknown[],
  suspended: false,
  assign: vi.fn(),
  failOverview: false,
}))

const company = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Acme Realty', status: s.suspended ? 'suspended' : 'active', suspended_at: s.suspended ? '2030-01-02T00:00:00Z' : null,
  suspended_reason: s.suspended ? 'Unpaid invoice' : null, plan: 'free', plan_label: 'Free', created_at: '2030-01-01T00:00:00Z',
  owners: [{ id: 'u1', full_name: 'Alice', email: 'alice@acme.com' }],
  usage: { members: { used: 3, limit: 10, overridden: false }, leads: { used: 40, limit: 1000, overridden: false }, documents: { used: 0, limit: 25, overridden: false } },
  last_activity: null, recent_audit: [], ...over,
})

vi.mock('../lib/api', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  supportStore: { set: (v: unknown) => s.calls.push(['store', v]), get: () => null, clear: () => {} },
  platformApi: {
    overview: async () => {
      if (s.failOverview) throw new Error('Two-factor login must be turned on')
      return { companies: 2, active: 1, suspended: 1, new_last_30_days: 2, members: 5, leads: 40, by_plan: { free: 2 }, open_support_sessions: 0 }
    },
    companies: async (p: unknown) => {
      s.calls.push(['companies', p])
      return { items: [{ id: 'c1', name: 'Acme Realty', status: 'active', plan: 'free', created_at: '2030-01-01T00:00:00Z', owner: { id: 'u1', full_name: 'Alice', email: 'alice@acme.com' }, members: 3, leads: 40, documents: 0, last_activity: null }], total: 1, page: 1, page_size: 15 }
    },
    company: async () => company(),
    changePlan: async (id: string, b: unknown) => { s.calls.push(['plan', id, b]); return company({ plan: 'pro' }) },
    suspend: async (id: string, r: string) => { s.calls.push(['suspend', id, r]); s.suspended = true; return company() },
    unsuspend: async (id: string) => { s.calls.push(['unsuspend', id]); s.suspended = false; return company() },
    startView: async (id: string, r: string) => { s.calls.push(['view', id, r]); return { session_id: 'sess1', token: 'tok', expires_at: '2030-01-01T00:30:00Z', organization_id: id, organization_name: 'Acme Realty' } },
  },
}))
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import Platform from './Platform'
import PlatformCompany from './PlatformCompany'

const wrap = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/platform" element={<Platform />} />
          <Route path="/platform/companies/:id" element={<PlatformCompany />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  s.calls = []
  s.suspended = false
  s.failOverview = false
  Object.defineProperty(window, 'location', { value: { ...window.location, assign: s.assign }, writable: true })
  s.assign.mockClear()
})

describe('Platform console', () => {
  it('lists companies with their owner and totals', async () => {
    wrap('/platform')
    expect(await screen.findByRole('link', { name: 'Acme Realty' })).toHaveAttribute('href', '/platform/companies/c1')
    expect(screen.getByText('alice@acme.com')).toBeInTheDocument()
    expect(await screen.findByText('2 new in 30 days')).toBeInTheDocument()
  })

  it('searches and filters on the server', async () => {
    wrap('/platform')
    await screen.findByRole('link', { name: 'Acme Realty' })
    await userEvent.type(screen.getByLabelText('Find a company'), 'acme')
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'suspended')
    await waitFor(() => expect(s.calls.at(-1)).toEqual(['companies', { q: 'acme', status: 'suspended', plan: undefined, page: 1, page_size: 15 }]))
  })

  it('explains what an operator without two-factor needs', async () => {
    s.failOverview = true
    wrap('/platform')
    expect(await screen.findByText(/Two-factor login must be turned on/)).toBeInTheDocument()
    expect(screen.getByText(/two-factor login turned on/)).toBeInTheDocument()
  })
})

describe('Company page', () => {
  it('saves a plan with an empty box meaning "plan default"', async () => {
    wrap('/platform/companies/c1')
    await screen.findByRole('heading', { name: /Acme Realty/ })
    await userEvent.selectOptions(screen.getByLabelText('Plan'), 'pro')
    await userEvent.type(screen.getByLabelText('Leads limit'), '500')
    await userEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    await waitFor(() => expect(s.calls).toContainEqual(['plan', 'c1', { plan: 'pro', member_limit: null, lead_limit: 500, document_limit: null }]))
  })

  it('refuses a limit that is not a whole number', async () => {
    wrap('/platform/companies/c1')
    await screen.findByRole('heading', { name: /Acme Realty/ })
    await userEvent.type(screen.getByLabelText('People limit'), '1.5')
    expect(screen.getByRole('button', { name: 'Save plan' })).toBeDisabled()
  })

  it('will not suspend without a real reason, then does', async () => {
    wrap('/platform/companies/c1')
    await userEvent.click(await screen.findByRole('button', { name: /Suspend/ }))
    const go = screen.getByRole('button', { name: 'Suspend company' })
    expect(go).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Reason'), 'short')
    expect(go).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Reason'), ' but now long enough')
    await userEvent.click(go)
    await waitFor(() => expect(s.calls).toContainEqual(['suspend', 'c1', 'short but now long enough']))
    expect(await screen.findByRole('button', { name: /Reactivate/ })).toBeInTheDocument()
  })

  it('reactivates after confirming', async () => {
    s.suspended = true
    wrap('/platform/companies/c1')
    await userEvent.click(await screen.findByRole('button', { name: /Reactivate/ }))
    await userEvent.click(screen.getAllByRole('button', { name: 'Reactivate' }).at(-1)!)
    await waitFor(() => expect(s.calls).toContainEqual(['unsuspend', 'c1']))
  })

  it('starts a read-only view: reason first, token kept for this tab, then opens the app', async () => {
    wrap('/platform/companies/c1')
    await userEvent.click(await screen.findByRole('button', { name: /View as company/ }))
    await userEvent.type(screen.getByLabelText('Reason'), 'Ticket 4821 missing leads')
    await userEvent.click(screen.getByRole('button', { name: 'Start viewing' }))
    await waitFor(() => expect(s.assign).toHaveBeenCalledWith('/dashboard'))
    expect(s.calls).toContainEqual(['view', 'c1', 'Ticket 4821 missing leads'])
    expect(s.calls).toContainEqual(['store', { token: 'tok', session_id: 'sess1', expires_at: '2030-01-01T00:30:00Z', organization_name: 'Acme Realty' }])
  })
})