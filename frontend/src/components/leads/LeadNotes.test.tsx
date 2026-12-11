import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ notes: [] as Record<string, unknown>[], added: [] as unknown[], updated: [] as unknown[], removed: [] as string[], role: 'employee' }))
const note = (o: Record<string, unknown> = {}) => ({
  id: 'n1', lead_id: 'L', body: 'Call @Eve Adams <b>today</b>', author_id: 'u1', author_name: 'Olivia',
  mentions: [{ id: 'e1', name: 'Eve Adams' }], pinned: false, can_edit: true, can_delete: true,
  created_at: new Date().toISOString(), edited_at: null, ...o,
})
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f: string) => f,
  authApi: { team: async () => [{ id: 'e1', full_name: 'Eve Adams', email: 'e@x.com', role: 'employee' }, { id: 'm1', full_name: 'Mo Mehta', email: 'm@x.com', role: 'manager' }] },
  notesApi: {
    list: async () => st.notes,
    add: async (_l: string, body: string, mentions: string[]) => { st.added.push([body, mentions]); return note() },
    update: async (_l: string, id: string, c: unknown) => { st.updated.push([id, c]); return note() },
    remove: async (_l: string, id: string) => { st.removed.push(id) },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ can: (r: string) => canFor(st.role)(r) }) }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import LeadNotes from './LeadNotes'
import { canFor } from '../../test/permissions'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LeadNotes leadId="L" />
    </QueryClientProvider>,
  )

beforeEach(() => {
  st.notes = []
  st.added = []
  st.updated = []
  st.removed = []
  st.role = 'employee'
})

describe('LeadNotes', () => {
  it('shows an empty state', async () => {
    setup()
    expect(await screen.findByText(/No notes yet/)).toBeInTheDocument()
  })

  it('shows notes as plain text with the mention highlighted', async () => {
    st.notes = [note()]
    setup()
    expect(await screen.findByText('@Eve Adams')).toHaveClass('text-brand')
    expect(screen.getByText(/<b>today<\/b>/)).toBeInTheDocument() // markup is shown as text, never run
  })

  it('offers teammates after @, inserts the pick and sends the mention id', async () => {
    setup()
    const box = await screen.findByLabelText('New note')
    await userEvent.type(box, 'ask @ev')
    await userEvent.click(await screen.findByRole('option', { name: 'Eve Adams' }))
    expect(box).toHaveValue('ask @Eve Adams ')
    await userEvent.type(box, 'to call')
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(st.added).toEqual([['ask @Eve Adams to call', ['e1']]]))
  })

  it('picks with the keyboard', async () => {
    setup()
    const box = await screen.findByLabelText('New note')
    await userEvent.type(box, '@m')
    await screen.findByRole('option', { name: 'Mo Mehta' })
    await userEvent.keyboard('{Enter}')
    expect(box).toHaveValue('@Mo Mehta ')
  })

  it('does not add an empty note', async () => {
    setup()
    await screen.findByLabelText('New note')
    expect(screen.getByRole('button', { name: 'Add note' })).toBeDisabled()
  })

  it('edits, pins and deletes with a confirmation', async () => {
    st.notes = [note({ body: 'plain', mentions: [] })]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Pin note' }))
    await waitFor(() => expect(st.updated[0]).toEqual(['n1', { pinned: true }]))
    await userEvent.click(screen.getByRole('button', { name: 'Edit note' }))
    const box = screen.getByLabelText('Note text')
    await userEvent.clear(box)
    await userEvent.type(box, 'changed')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(st.updated[1]).toEqual(['n1', { body: 'changed', mentions: [] }]))
    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }))
    expect(st.removed).toEqual([]) // asks first
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(st.removed).toEqual(['n1']))
  })

  it("hides edit and delete on other people's notes for an employee", async () => {
    st.notes = [note({ can_edit: false, can_delete: false })]
    setup()
    await screen.findByText('@Eve Adams')
    expect(screen.queryByRole('button', { name: 'Edit note' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete note' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Pin note' })).toBeNull()
  })
})