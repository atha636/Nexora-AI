import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ResultBlocks } from './Blocks'

const lead = (id: string, name: string, priority: string, last: string | null) => ({
  id, name, company: null, city: 'Delhi', email: null, status: 'new', priority, last_contacted_at: last,
})
const blocks = [
  {
    type: 'leads',
    data: {
      returned: 3, total_matching: 3, filters: {},
      leads: [lead('1', 'Charu', 'low', '2026-01-02T00:00:00Z'), lead('2', 'Asha', 'high', null), lead('3', 'Bhim', 'medium', '2026-03-01T00:00:00Z')],
    },
  },
] as never

const order = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent)

describe('lead table in chat', () => {
  it('sorts by a column, flips on a second click, and ranks priority high to low', async () => {
    render(<MemoryRouter><ResultBlocks blocks={blocks} messageId="m1" /></MemoryRouter>)
    expect(order()).toEqual(['Charu', 'Asha', 'Bhim'])
    await userEvent.click(screen.getByRole('button', { name: /Name/ }))
    expect(order()).toEqual(['Asha', 'Bhim', 'Charu'])
    await userEvent.click(screen.getByRole('button', { name: /Name/ }))
    expect(order()).toEqual(['Charu', 'Bhim', 'Asha'])
    await userEvent.click(screen.getByRole('button', { name: /Priority/ }))
    expect(order()).toEqual(['Asha', 'Bhim', 'Charu'])
    await userEvent.click(screen.getByRole('button', { name: /Last contacted/ }))
    expect(order()[0]).toBe('Asha') // never contacted first
    expect(screen.getByRole('columnheader', { name: /Last contacted/ })).toHaveAttribute('aria-sort', 'ascending')
  })
})