import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ list: [] as Record<string, unknown>[], created: [] as unknown[], removed: [] as string[], logged: [] as string[] }))
const tpl = (o: Record<string, unknown>) => ({ id: 't1', name: 'Follow up', kind: 'email', subject: 'Hi {{name}}', body: 'Hello {{name}}', can_edit: true, ...o })
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f: string) => f,
  templatesApi: {
    list: async () => st.list,
    meta: async () => ({ placeholders: { name: 'Lead name', city: 'City' }, whatsapp_max: 1000 }),
    create: async (b: unknown) => {
      st.created.push(b)
      return tpl({})
    },
    update: async () => tpl({}),
    remove: async (id: string) => {
      st.removed.push(id)
    },
    render: async () => ({ subject: 'Hi Asha', body: 'Hello Asha', missing: [] }),
  },
  contactApi: {
    log: async (_id: string, c: string) => {
      st.logged.push(c)
    },
  },
}))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import TemplateManager from './TemplateManager'
import ContactButtons from '../leads/ContactButtons'

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)
const lead = (phone: string | null) => ({ id: 'l1', name: 'Asha', phone }) as never

beforeEach(() => {
  st.list = []
  st.created = []
  st.removed = []
  st.logged = []
})

describe('TemplateManager', () => {
  it('shows an empty state', async () => {
    wrap(<TemplateManager open onClose={() => {}} />)
    expect(await screen.findByText(/No templates yet/)).toBeInTheDocument()
  })

  it('creates a template and inserts a placeholder', async () => {
    const user = userEvent.setup()
    wrap(<TemplateManager open onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /New/ }))
    await user.type(screen.getByLabelText('Name'), 'Intro')
    await user.type(screen.getByLabelText('Subject'), 'Hello')
    await user.click(await screen.findByRole('button', { name: '{{name}}' }))
    await user.click(screen.getByRole('button', { name: 'Save template' }))
    await waitFor(() => expect(st.created).toHaveLength(1))
    expect(st.created[0]).toMatchObject({ name: 'Intro', kind: 'email', body: '{{name}}' })
  })

  it('hides edit controls for templates the user cannot change', async () => {
    st.list = [tpl({ can_edit: false })]
    wrap(<TemplateManager open onClose={() => {}} />)
    expect(await screen.findByText('Follow up')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Delete Follow up/ })).toBeNull()
  })

  it('confirms before deleting', async () => {
    const user = userEvent.setup()
    st.list = [tpl({})]
    wrap(<TemplateManager open onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Delete Follow up' }))
    expect(st.removed).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(st.removed).toEqual(['t1']))
  })
})

describe('ContactButtons', () => {
  it('builds call and WhatsApp links and records contact', async () => {
    const user = userEvent.setup()
    wrap(<ContactButtons lead={lead('98765 43210')} />)
    const call = screen.getByRole('link', { name: /Call/ })
    expect(call).toHaveAttribute('href', 'tel:+919876543210')
    const wa = screen.getByRole('link', { name: /WhatsApp/ })
    expect(wa.getAttribute('href')).toContain('https://wa.me/919876543210')
    expect(wa).toHaveAttribute('rel', 'noopener noreferrer')
    call.addEventListener('click', (e) => e.preventDefault())
    await user.click(call)
    await waitFor(() => expect(st.logged).toEqual(['call']))
  })

  it('fills the chat with a chosen WhatsApp template', async () => {
    const user = userEvent.setup()
    st.list = [tpl({ id: 'w1', name: 'Nudge', kind: 'whatsapp', subject: '', body: 'Hello {{name}}' })]
    wrap(<ContactButtons lead={lead('9876543210')} />)
    await user.selectOptions(await screen.findByLabelText('WhatsApp message'), 'w1')
    await waitFor(() => expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toContain('text=Hello%20Asha'))
  })

  it('explains when the phone number is unusable', () => {
    wrap(<ContactButtons lead={lead('abc')} />)
    expect(screen.getByText(/Add a valid phone number/)).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })
})