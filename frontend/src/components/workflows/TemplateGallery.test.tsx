import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ calls: [] as string[], fails: '' }))
const T = (o: Record<string, unknown>) => ({
  id: 'a', category: 'New leads', name: 'Welcome a new lead', summary: 'Draft an intro.', trigger_type: 'lead_created',
  conditions: [], actions: [{ type: 'draft_email', tone: 'friendly', purpose: 'introduction' }, { type: 'request_approval' }], ...o,
})
vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown, f: string) => (e as Error)?.message || f,
  workflowsApi: {
    templates: async () => [
      T({}),
      T({ id: 'b', category: 'Nurture', name: 'Re-engage leads gone quiet', trigger_type: 'manual', conditions: [{ field: 'days_since_contact', op: 'gte', value: 7 }] }),
    ],
    useTemplate: async (id: string, name?: string) => {
      if (st.fails) throw new Error(st.fails)
      st.calls.push(`use:${id}:${name}`)
      return { id: 'w1', name: name ?? 'x' }
    },
  },
}))

import TemplateGallery from './TemplateGallery'
import { ToastProvider } from '../ui/Toast'

const setup = (canUse = true, onClose = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider><TemplateGallery open canUse={canUse} onClose={onClose} /></ToastProvider>
    </QueryClientProvider>,
  )
  return onClose
}
beforeEach(() => Object.assign(st, { calls: [], fails: '' }))

describe('TemplateGallery', () => {
  it('lists templates and filters by category', async () => {
    const user = userEvent.setup()
    setup()
    expect(await screen.findByText('Welcome a new lead')).toBeInTheDocument()
    expect(screen.getByText('Re-engage leads gone quiet')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Nurture' }))
    expect(screen.queryByText('Welcome a new lead')).toBeNull()
    expect(screen.getByText('Re-engage leads gone quiet')).toBeInTheDocument()
  })

  it('previews the steps, lets you rename, and creates it', async () => {
    const user = userEvent.setup()
    const onClose = setup()
    await user.click(await screen.findByRole('button', { name: 'Use template Welcome a new lead' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/Runs automatically when a lead is created/)).toBeInTheDocument()
    const name = within(dialog).getByLabelText('Name this workflow')
    await user.clear(name)
    await user.type(name, 'My welcome flow')
    await user.click(within(dialog).getByRole('button', { name: 'Create workflow' }))
    await waitFor(() => expect(st.calls).toEqual(['use:a:My welcome flow']))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('shows the server error and stays open', async () => {
    st.fails = 'Not allowed'
    const user = userEvent.setup()
    const onClose = setup()
    await user.click(await screen.findByRole('button', { name: 'Use template Welcome a new lead' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create workflow' }))
    expect(await screen.findByText('Not allowed')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('cannot create with an empty name', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('button', { name: 'Use template Welcome a new lead' }))
    const dialog = screen.getByRole('dialog')
    await user.clear(within(dialog).getByLabelText('Name this workflow'))
    expect(within(dialog).getByRole('button', { name: 'Create workflow' })).toBeDisabled()
  })

  it('lets non-admins browse but not use', async () => {
    setup(false)
    expect(await screen.findByText('Welcome a new lead')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Use template/ })).toBeNull()
    expect(screen.getAllByText('Ask an admin to use it')).toHaveLength(2)
  })
})