import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({ user: {} as Record<string, unknown>, sent: 0 }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: s.user }) }))
vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown) => String(e),
  authApi: { resendVerification: async () => { s.sent++; return { detail: 'ok', dev_verify_link: null } } },
}))

import VerifyEmailBanner from './VerifyEmailBanner'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VerifyEmailBanner />
    </QueryClientProvider>,
  )

describe('VerifyEmailBanner', () => {
  beforeEach(() => {
    s.sent = 0
    s.user = { email: 'a@x.com', email_verified: false, email_verification_available: true }
  })

  it('offers to send the link', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Send me the link' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Check your inbox')
    expect(s.sent).toBe(1)
  })

  it.each([
    ['already confirmed', { email_verified: true, email_verification_available: true }],
    ['no way to deliver', { email_verified: false, email_verification_available: false }],
  ])('stays hidden when %s', (_, flags) => {
    s.user = { email: 'a@x.com', ...flags }
    const { container } = setup()
    expect(container).toBeEmptyDOMElement()
  })
})
