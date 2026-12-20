import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  created: [] as Record<string, unknown>[],
  applied: [] as unknown[],
  drafted: [] as string[],
  deleted: [] as string[],
  draftFails: false,
  role: 'employee',
}))
const mk = (o: Record<string, unknown> = {}) => ({
  id: 'm1', lead_id: 'L1', lead_name: 'Priya', organizer_id: 'me', organizer_name: 'Me', title: 'Pricing call',
  starts_at: '2027-01-05T10:00:00Z', duration_minutes: 30, location: 'Zoom', agenda: null, status: 'scheduled',
  summary: null, created_at: '2026-12-01T00:00:00Z', ...o,
})
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f?: string) => f ?? 'error',
  meetingsApi: {
    list: async () => ({ items: st.rows, total: st.rows.length }),
    create: async (b: Record<string, unknown>) => { st.created.push(b); st.rows = [...st.rows, mk({ id: 'new', title: b.title })]; return mk() },
    update: async () => mk(),
    remove: async (id: string) => { st.deleted.push(id); st.rows = st.rows.filter((r) => r.id !== id) },
    calendar: async () => new Blob(['x']),
    draftNotes: async (_id: string, t: string) => {
      st.drafted.push(t)
      if (st.draftFails) throw new Error('down')
      return { summary: 'They want a quote.', tasks: [{ title: 'Send quote', due_in_days: 2 }, { title: 'Book demo', due_in_days: null }], model: 'fake' }
    },
    applyNotes: async (_id: string, b: unknown) => { st.applied.push(b); return mk({ status: 'done' }) },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, can: (r: string) => canFor(st.role)(r) }) }))
vi.mock('../../lib/download', () => ({ saveBlob: vi.fn() }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import LeadMeetings from './LeadMeetings'
import { canFor } from '../../test/permissions'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LeadMeetings leadId="L1" />
    </QueryClientProvider>,
  )

beforeEach(() => {
  st.rows = []
  st.created = []
  st.applied = []
  st.drafted = []
  st.deleted = []
  st.draftFails = false
  st.role = 'employee'
})

describe('LeadMeetings', () => {
  it('shows an empty state', async () => {
    setup()
    expect(await screen.findByText(/No meetings yet/)).toBeInTheDocument()
  })

  it('schedules a meeting with the typed title', async () => {
    const user = userEvent.setup()
    setup()
    await screen.findByText(/No meetings yet/)
    await user.click(screen.getByRole('button', { name: /Schedule/ }))
    const save = screen.getByRole('button', { name: 'Save meeting' })
    expect(save).toBeDisabled() // a title is required
    await user.type(screen.getByLabelText('Meeting title'), '  Demo  ')
    await user.click(save)
    await waitFor(() => expect(st.created).toHaveLength(1))
    expect(st.created[0]).toMatchObject({ lead_id: 'L1', title: 'Demo', duration_minutes: 30 })
  })

  it('lists meetings and hides edit actions from people who did not organize them', async () => {
    st.rows = [mk({ organizer_id: 'someone-else' })]
    setup()
    expect(await screen.findByText('Pricing call')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add Pricing call to calendar/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Notes for/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull()
  })

  it('lets a manager edit anyone’s meeting', async () => {
    st.role = 'manager'
    st.rows = [mk({ organizer_id: 'someone-else' })]
    setup()
    expect(await screen.findByRole('button', { name: /Notes for Pricing call/ })).toBeInTheDocument()
  })

  it('deletes a meeting', async () => {
    const user = userEvent.setup()
    st.rows = [mk()]
    setup()
    await user.click(await screen.findByRole('button', { name: /Delete Pricing call/ }))
    await waitFor(() => expect(st.deleted).toEqual(['m1']))
  })

  it('drafts notes, lets the person edit, and sends only what they approve', async () => {
    const user = userEvent.setup()
    st.rows = [mk()]
    setup()
    await user.click(await screen.findByRole('button', { name: /Notes for Pricing call/ }))
    const draft = screen.getByRole('button', { name: /Draft notes/ })
    expect(draft).toBeDisabled() // too short to be a transcript
    await user.type(screen.getByLabelText(/Paste the transcript/), 'We talked about pricing and she wants a quote.')
    await user.click(draft)
    expect(await screen.findByDisplayValue('They want a quote.')).toBeInTheDocument()
    expect(st.applied).toHaveLength(0) // a draft saves nothing
    await user.click(screen.getByRole('button', { name: 'Remove Book demo' }))
    await user.clear(screen.getByLabelText('Task title'))
    await user.type(screen.getByLabelText('Task title'), 'Send the revised quote')
    await user.click(screen.getByRole('button', { name: /Save notes and add 1 task/ }))
    await waitFor(() => expect(st.applied).toHaveLength(1))
    const sent = st.applied[0] as { summary: string; tasks: { title: string; due_at: string | null }[] }
    expect(sent.summary).toBe('They want a quote.')
    expect(sent.tasks).toHaveLength(1)
    expect(sent.tasks[0].title).toBe('Send the revised quote')
    expect(sent.tasks[0].due_at).toBeTruthy()
  })

  it('stays on the transcript step when the draft fails', async () => {
    const user = userEvent.setup()
    st.rows = [mk()]
    st.draftFails = true
    setup()
    await user.click(await screen.findByRole('button', { name: /Notes for Pricing call/ }))
    await user.type(screen.getByLabelText(/Paste the transcript/), 'A long enough transcript of the meeting.')
    await user.click(screen.getByRole('button', { name: /Draft notes/ }))
    await waitFor(() => expect(st.drafted).toHaveLength(1))
    expect(screen.getByLabelText(/Paste the transcript/)).toBeInTheDocument()
    expect(st.applied).toHaveLength(0)
  })
})