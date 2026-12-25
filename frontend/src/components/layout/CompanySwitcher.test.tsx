import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  list: [] as { id: string; name: string; role_label: string; status: string; current: boolean }[],
  switched: [] as string[],
  saved: [] as string[],
  reloads: 0,
  fail: false,
  support: null as unknown,
}))
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f?: string) => f ?? 'error',
  tokenStore: { set: (t: string) => st.saved.push(t) },
  authApi: {
    companies: async () => st.list,
    switchCompany: async (id: string) => {
      if (st.fail) throw new Error('no')
      st.switched.push(id)
      return { access_token: 'new-token' }
    },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', support: st.support } }) }))
vi.mock('../../lib/session', () => ({ reloadApp: () => st.reloads++ }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import CompanySwitcher from './CompanySwitcher'

const co = (id: string, name: string, o = {}) => ({ id, name, role_label: 'Owner', status: 'active', current: false, ...o })
const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CompanySwitcher />
    </QueryClientProvider>,
  )

beforeEach(() => {
  Object.assign(st, { list: [co('a', 'Acme', { current: true }), co('b', 'Beta')], switched: [], saved: [], reloads: 0, fail: false, support: null })
})

describe('CompanySwitcher', () => {
  it('stays out of the way for someone with one company', async () => {
    st.list = [co('a', 'Acme', { current: true })]
    setup()
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('switches, saves the new token and reloads so nothing old stays on screen', async () => {
    const user = userEvent.setup()
    setup()
    const box = await screen.findByRole('combobox', { name: 'Company' })
    expect(box).toHaveValue('a')
    await user.selectOptions(box, 'b')
    await waitFor(() => expect(st.reloads).toBe(1))
    expect(st.switched).toEqual(['b'])
    expect(st.saved).toEqual(['new-token'])
  })

  it('keeps the current sign-in when switching fails', async () => {
    const user = userEvent.setup()
    st.fail = true
    setup()
    await user.selectOptions(await screen.findByRole('combobox'), 'b')
    await waitFor(() => expect(screen.getByRole('combobox')).toBeEnabled())
    expect(st.saved).toEqual([])
    expect(st.reloads).toBe(0)
  })

  it('marks a suspended company and does not let you pick it', async () => {
    st.list = [co('a', 'Acme', { current: true }), co('b', 'Beta', { status: 'suspended' })]
    setup()
    expect(await screen.findByRole('option', { name: 'Beta (suspended)' })).toBeDisabled()
  })
})