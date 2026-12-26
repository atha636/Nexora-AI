import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], manager: false, earlier: [] as { amount: number }[] }))
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f: string) => f,
  authApi: { team: async () => [{ id: 'u1', full_name: 'Neha Gupta' }] },
  salesApi: {
    forLead: async () => st.earlier,
    create: async (body: Record<string, unknown>) => {
      st.sent.push(body)
      return {}
    },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ can: () => st.manager }) }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import RecordSaleModal from './RecordSaleModal'

const setup = (status = 'qualified', justWon = false, onClose = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RecordSaleModal lead={{ id: 'l1', name: 'Priya', status: status as 'won' }} justWon={justWon} onClose={onClose} />
    </QueryClientProvider>,
  )
  return onClose
}

describe('RecordSaleModal', () => {
  beforeEach(() => {
    st.sent = []
    st.manager = false
    st.earlier = []
  })

  it('records the amount and marks an open lead as won', async () => {
    const onClose = setup()
    await userEvent.type(screen.getByLabelText('Amount (₹)'), '75000')
    await userEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(st.sent).toEqual([{ lead_id: 'l1', amount: 75000, mark_won: true }])
  })

  it('refuses an empty or zero amount without calling the server', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    expect(screen.getByRole('alert')).toHaveTextContent('greater than zero')
    expect(st.sent).toEqual([])
  })

  it('can be skipped after a deal is won', async () => {
    const onClose = setup('won', true)
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(onClose).toHaveBeenCalled()
    expect(st.sent).toEqual([])
  })

  it('warns when the lead already has a sale', async () => {
    st.earlier = [{ amount: 5000 }]
    setup('won')
    expect(await screen.findByText(/already recorded/)).toBeInTheDocument()
  })

  it('lets only managers choose who gets the credit', () => {
    setup()
    expect(screen.queryByLabelText('Credit to')).toBeNull()
  })
})