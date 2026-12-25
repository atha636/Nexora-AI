import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  existing: true,
  signedIn: false,
  joins: [] as { password: string; code?: string }[],
  saved: [] as string[],
  reloads: 0,
  needCode: false,
}))
vi.mock('../lib/api', () => ({
  errorMessage: (_e: unknown, f?: string) => f ?? 'error',
  tokenStore: { set: (t: string) => st.saved.push(t) },
  invitesApi: {
    info: async () => ({ organization_name: 'Acme', email: 'bea@x.com', role: 'employee', role_label: 'Employee', existing_account: st.existing }),
    join: async (_t: string, body: { password: string; code?: string }) => {
      st.joins.push(body)
      if (body.password === 'wrong') throw new Error('bad')
      return st.needCode && !body.code ? { mfa_required: true } : { access_token: 'tok' }
    },
  },
}))
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: st.signedIn ? { id: 'u' } : null, acceptInvite: async () => {} }) }))
vi.mock('../lib/session', () => ({ reloadApp: () => st.reloads++ }))
vi.mock('../components/auth/AuthShell', () => ({
  default: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}))

import AcceptInvite from './AcceptInvite'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/invite/abc']}>
        <Routes>
          <Route path="/invite/:token" element={<AcceptInvite />} />
          <Route path="/dashboard" element={<p>dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  Object.assign(st, { existing: true, signedIn: false, joins: [], saved: [], reloads: 0, needCode: false })
})

describe('AcceptInvite for an existing account', () => {
  it('asks only for the password and then joins', async () => {
    const user = userEvent.setup()
    setup()
    expect(await screen.findByRole('heading', { name: 'Join Acme' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Your name')).toBeNull()
    await user.type(screen.getByLabelText('Your password'), 'supersecret1')
    await user.click(screen.getByRole('button', { name: 'Join company' }))
    await waitFor(() => expect(st.reloads).toBe(1))
    expect(st.joins).toEqual([{ password: 'supersecret1' }])
    expect(st.saved).toEqual(['tok'])
  })

  it('asks for a two-factor code when the account uses one', async () => {
    const user = userEvent.setup()
    st.needCode = true
    setup()
    await user.type(await screen.findByLabelText('Your password'), 'supersecret1')
    await user.click(screen.getByRole('button', { name: 'Join company' }))
    await user.type(await screen.findByLabelText('Two-factor code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Join company' }))
    await waitFor(() => expect(st.saved).toEqual(['tok']))
    expect(st.joins[1]).toEqual({ password: 'supersecret1', code: '123456' })
  })

  it('shows the error and keeps the form on a wrong password', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(await screen.findByLabelText('Your password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Join company' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(st.saved).toEqual([])
  })

  it('still offers to join when already signed in', async () => {
    st.signedIn = true
    setup()
    expect(await screen.findByRole('button', { name: 'Join company' })).toBeInTheDocument()
  })

  it('sends a signed-in person away from an invitation to create a new account', async () => {
    st.signedIn = true
    st.existing = false
    setup()
    expect(await screen.findByText('dashboard')).toBeInTheDocument()
  })
})