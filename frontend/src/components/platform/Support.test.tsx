import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  calls: [] as unknown[],
  assign: vi.fn(),
  plan: { plan: 'free', plan_label: 'Free', usage: { members: { used: 9, limit: 10, overridden: false }, leads: { used: 5, limit: null, overridden: false }, documents: { used: 0, limit: 25, overridden: true } } },
  access: [] as unknown[],
  can: true,
}))

vi.mock('../layout/CompanySwitcher', () => ({ default: () => null }))
vi.mock('../../lib/api', () => ({
  supportStore: { clear: () => s.calls.push('cleared'), get: () => null, set: () => {} },
  platformApi: { endView: async (id: string) => { s.calls.push(['end', id]) } },
  planApi: { usage: async () => s.plan, supportAccess: async () => s.access },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: s.user, can: () => s.can, logout: () => s.calls.push('logout') }) }))

import PlanAndSupport from '../company/PlanAndSupport'
import ProtectedRoute from '../ProtectedRoute'
import PlatformGuard from './PlatformGuard'
import SupportBanner from './SupportBanner'
import { Route, Routes } from 'react-router-dom'

const base = { organization: { id: 'o', name: 'Acme', status: 'active' }, is_platform_admin: false, support: null }
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

beforeEach(() => {
  s.user = { ...base }
  s.calls = []
  s.access = []
  s.can = true
  Object.defineProperty(window, 'location', { value: { ...window.location, assign: s.assign }, writable: true })
  s.assign.mockClear()
})

describe('SupportBanner', () => {
  it('is invisible to normal users', () => {
    render(<SupportBanner />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says who you are viewing, that it is read-only, and exits through the server', async () => {
    s.user = { ...base, support: { session_id: 'sess1', expires_at: new Date(Date.now() + 12 * 60_000).toISOString(), reason: 'x', operator_name: 'Ops' } }
    render(<SupportBanner />)
    expect(screen.getByRole('status')).toHaveTextContent('Viewing Acme as support · read-only · ends in 12 min')
    await userEvent.click(screen.getByRole('button', { name: 'Exit' }))
    await waitFor(() => expect(s.assign).toHaveBeenCalledWith('/platform'))
    expect(s.calls).toEqual([['end', 'sess1'], 'cleared'])
  })
})

describe('ProtectedRoute and suspension', () => {
  const route = () =>
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes><Route element={<ProtectedRoute />}><Route path="dashboard" element={<p>the app</p>} /></Route></Routes>
      </MemoryRouter>,
    )
  it('shows a calm screen instead of the app for a suspended company', () => {
    s.user = { ...base, organization: { ...base.organization, status: 'suspended' } }
    route()
    expect(screen.getByRole('alert')).toHaveTextContent('Acme is suspended')
    expect(screen.queryByText('the app')).toBeNull()
  })
  it('lets a support view through even when the company is suspended', () => {
    s.user = { ...base, organization: { ...base.organization, status: 'suspended' }, support: { session_id: 's' } }
    route()
    expect(screen.getByText('the app')).toBeInTheDocument()
  })
  it('shows the app normally', () => {
    route()
    expect(screen.getByText('the app')).toBeInTheDocument()
  })
})

describe('PlatformGuard', () => {
  const guard = () =>
    render(
      <MemoryRouter initialEntries={['/platform']}>
        <Routes><Route element={<PlatformGuard />}><Route path="platform" element={<p>console</p>} /></Route></Routes>
      </MemoryRouter>,
    )
  it('hides the console from everyone but operators', () => {
    guard()
    expect(screen.queryByText('console')).toBeNull()
    expect(screen.getByText('Page not found')).toBeInTheDocument()
  })
  it('opens for an operator, but not while they are inside a company support view', () => {
    s.user = { ...base, is_platform_admin: true }
    const { unmount } = guard()
    expect(screen.getByText('console')).toBeInTheDocument()
    unmount()
    s.user = { ...base, is_platform_admin: true, support: { session_id: 's' } }
    guard()
    expect(screen.queryByText('console')).toBeNull()
  })
})

describe('PlanAndSupport', () => {
  const show = () => render(<QueryClientProvider client={qc()}><PlanAndSupport /></QueryClientProvider>)
  it('shows usage against each limit', async () => {
    show()
    expect(await screen.findByText('9 / 10')).toBeInTheDocument()
    expect(screen.getByText('5 / unlimited')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'People used' })).toHaveAttribute('aria-valuenow', '90')
    expect(screen.getByText('Nobody from Nexora has looked at your data.')).toBeInTheDocument()
  })
  it('lists every support view with its reason', async () => {
    s.access = [{ id: 'a1', admin_name: 'Ops Person', reason: 'Ticket 4821', started_at: '2030-01-01T00:00:00Z', expires_at: '2030-01-01T00:30:00Z', ended_at: null }]
    show()
    expect(await screen.findByText('“Ticket 4821”')).toBeInTheDocument()
    expect(screen.getByText('Ops Person')).toBeInTheDocument()
  })
  it('renders nothing for people who cannot manage settings', () => {
    s.can = false
    const { container } = show()
    expect(container).toBeEmptyDOMElement()
  })
})