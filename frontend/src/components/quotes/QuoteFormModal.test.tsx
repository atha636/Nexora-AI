import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({ sent: [] as unknown[] }))
vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown) => String(e),
  quotesApi: {
    defaults: async () => ({ seller_details: 'Acme, Delhi', tax_percent: 18 }),
    create: async (leadId: string, body: unknown) => { s.sent.push([leadId, body]); return { id: 'q', lead_id: leadId } },
  },
}))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import QuoteFormModal from './QuoteFormModal'
import { previewTotals } from './quoteUtils'

describe('quotes', () => {
  it('adds up the same way as the server', () => {
    expect(previewTotals([{ description: 'a', quantity: 1, unit_price: 1000 }, { description: 'b', quantity: 3, unit_price: 333.33 }], 18))
      .toEqual({ subtotal: 1999.99, tax: 360, total: 2359.99 })
  })

  it('starts with the last business details and sends what was typed', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <QuoteFormModal leadId="l1" onClose={() => {}} onSaved={() => {}} />
      </QueryClientProvider>,
    )
    const save = await screen.findByRole('button', { name: 'Save quote' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Title'), 'Website')
    await userEvent.type(screen.getByLabelText('Item 1 description'), 'Setup')
    await userEvent.type(screen.getByLabelText('Item 1 price'), '500')
    await userEvent.click(save)
    expect(s.sent).toEqual([['l1', {
      title: 'Website', items: [{ description: 'Setup', quantity: 1, unit_price: 500 }], tax_percent: 18,
      valid_until: null, seller_details: 'Acme, Delhi', notes: '',
    }]])
  })
})
