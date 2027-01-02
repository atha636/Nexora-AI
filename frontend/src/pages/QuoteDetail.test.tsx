import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({ quote: {} as Record<string, unknown>, calls: [] as unknown[] }))
vi.mock('../lib/api', () => ({
  errorMessage: (e: unknown) => String(e),
  accountApi: { logoBlob: vi.fn() },
  quotesApi: {
    get: async () => s.quote,
    accept: async (_: string, record: boolean) => { s.calls.push(['accept', record]); return { ...s.quote, status: 'accepted' } },
    paid: async () => { s.calls.push(['paid']); return s.quote },
  },
}))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ user: { organization: { id: 'o', name: 'Acme', brand_color: null, logo_version: null } }, can: () => false }),
}))
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))
vi.mock('../lib/celebrate', () => ({ celebrate: () => {} }))

import QuoteDetail from './QuoteDetail'

const base = {
  id: 'q1', number: 'Q-0001', invoice_number: null, status: 'sent', title: 'Website', lead_id: 'l1', customer_name: 'Priya',
  customer_company: null, customer_email: null, seller_details: 'GSTIN 07', notes: '',
  items: [{ description: 'Setup', quantity: 1, unit_price: 1000, amount: 1000 }], tax_percent: 18, subtotal: 1000, tax: 180, total: 1180,
  valid_until: null, due_date: null, overdue: false, sale_recorded: false, accepted_at: null, invoiced_at: null, paid_at: null,
  created_at: '2027-01-02T10:00:00Z',
}
const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/quotes/q1']}>
        <Routes><Route path="quotes/:id" element={<QuoteDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

describe('QuoteDetail', () => {
  beforeEach(() => { s.calls = []; s.quote = { ...base } })

  it('records the sale before tax, and lets it be switched off', async () => {
    setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Accepted' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('₹1,000.00 (before tax)')
    await userEvent.click(within(dialog).getByRole('checkbox'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark accepted' }))
    expect(s.calls).toEqual([['accept', false]])
  })

  it('offers only what fits an unpaid invoice', async () => {
    s.quote = { ...base, status: 'accepted', invoice_number: 'INV-0001', invoiced_at: base.created_at }
    setup()
    expect(await screen.findByRole('article', { name: 'Invoice' })).toHaveTextContent('Billed to')
    for (const name of ['Edit', 'Accepted', 'Delete', 'Create invoice', 'Undo paid']) expect(screen.queryByRole('button', { name })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Mark as paid' }))
    expect(s.calls).toEqual([['paid']])
  })
})
