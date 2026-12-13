import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ mfa: true, calls: [] as string[], codeFails: false, token: null as string | null }))
vi.mock('../lib/api', () => ({
  errorMessage: (e: unknown, f: string) => (e as Error)?.message || f,
  UNAUTHORIZED_EVENT: 'x',
  tokenStore: { get: () => st.token, set: (t: string) => { st.token = t }, clear: () => { st.token = null } },
  authApi: {
    me: async () => ({ id: 'u', email: 'a@x.com', full_name: 'A', role: 'owner', organization: { id: 'o', name: 'Acme' } }),
    logout: async () => {},
    login: async (email: string, password: string) => {
      st.calls.push(`login:${email}:${password}`)
      return st.mfa ? { access_token: null, mfa_required: true, mfa_token: 'tmp' } : { access_token: 'real', mfa_required: false, mfa_token: null }
    },
    loginWithCode: async (tok: string, code: string) => {
      st.calls.push(`code:${tok}:${code}`)
      if (st.codeFails) throw new Error('That code isn’t right.')
      return { access_token: 'real' }
    },
  },
}))

import Login from './Login'
import { AuthProvider } from '../lib/auth'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><AuthProvider><Login /></AuthProvider></MemoryRouter>
    </QueryClientProvider>,
  )
const passwordStep = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText('Email'), 'a@x.com')
  await user.type(screen.getByLabelText('Password'), 'pw12345678')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}
beforeEach(() => Object.assign(st, { mfa: true, calls: [], codeFails: false, token: null }))

describe('login with two-factor', () => {
  it('asks for the code instead of signing in, and does not keep a token yet', async () => {
    const user = userEvent.setup()
    setup()
    await passwordStep(user)
    expect(await screen.findByLabelText('Authentication code')).toBeInTheDocument()
    expect(st.token).toBeNull()
  })

  it('signs in once the code is accepted', async () => {
    const user = userEvent.setup()
    setup()
    await passwordStep(user)
    await user.type(await screen.findByLabelText('Authentication code'), ' 123456 ')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    await waitFor(() => expect(st.token).toBe('real'))
    expect(st.calls).toContain('code:tmp:123456')
  })

  it('shows a wrong code and lets you go back', async () => {
    st.codeFails = true
    const user = userEvent.setup()
    setup()
    await passwordStep(user)
    await user.type(await screen.findByLabelText('Authentication code'), '000000')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('code')
    expect(st.token).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
  })

  it('signs in directly when two-factor is off', async () => {
    st.mfa = false
    const user = userEvent.setup()
    setup()
    await passwordStep(user)
    await waitFor(() => expect(st.token).toBe('real'))
    expect(screen.queryByLabelText('Authentication code')).toBeNull()
  })

  it('has an eye button that shows and hides the password', async () => {
    const user = userEvent.setup()
    setup()
    const box = screen.getByLabelText('Password')
    expect(box).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'Show password' }))
    expect(box).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(box).toHaveAttribute('type', 'password')
  })
})