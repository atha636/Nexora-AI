import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  forms: [] as Record<string, unknown>[],
  submitted: [] as Record<string, unknown>[],
  infoFails: false,
  submitFails: '',
  rotated: 0,
}))
const form = (o: Record<string, unknown> = {}) => ({
  id: 'f1', name: 'Website contact', slug: 'abcdefghijklmnopqrstuvwxyz123456', title: 'Talk to us', description: null,
  success_message: 'Thanks!', ask_phone: true, ask_company: false, ask_city: false, ask_message: true,
  default_priority: 'medium', assigned_to: null, is_active: true, created_at: '2026-12-01T10:00:00Z', leads_total: 3, leads_today: 1, ...o,
})
vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown, f: string) => (e as Error)?.message || f,
  authApi: { team: async () => [] },
  formLink: (s: string) => `http://app.test/f/${s}`,
  formEmbed: (s: string) => `<iframe src="http://app.test/f/${s}"></iframe>`,
  leadFormsApi: {
    list: async () => st.forms,
    create: async () => form(),
    update: async () => form(),
    rotate: async () => { st.rotated++; return form() },
    remove: async () => undefined,
  },
  publicFormsApi: {
    get: async () => {
      if (st.infoFails) throw new Error('nope')
      return { title: 'Talk to us', description: 'We reply fast', organization_name: 'Acme', ask_phone: true, ask_company: false, ask_city: true, ask_message: true, token: 't.k' }
    },
    submit: async (_s: string, body: Record<string, unknown>) => {
      if (st.submitFails) throw new Error(st.submitFails)
      st.submitted.push(body)
      return { ok: true, message: 'Thanks a lot!' }
    },
  },
}))

import { ToastProvider } from '../ui/Toast'
import LeadForms from '../../pages/LeadForms'
import PublicForm from '../../pages/PublicForm'

const wrap = (ui: React.ReactNode, path = '/') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></ToastProvider>
  </QueryClientProvider>
)
const renderPublic = () => render(wrap(<Routes><Route path="/f/:slug" element={<PublicForm />} /></Routes>, '/f/abcdefghijklmnopqrstuvwxyz123456'))

beforeEach(() => Object.assign(st, { forms: [], submitted: [], infoFails: false, submitFails: '', rotated: 0 }))

describe('public form', () => {
  it('shows only the fields the form asks for, plus a hidden honeypot', async () => {
    renderPublic()
    expect(await screen.findByRole('heading', { name: 'Talk to us' })).toBeInTheDocument()
    expect(screen.getByLabelText('Phone')).toBeInTheDocument()
    expect(screen.getByLabelText('City')).toBeInTheDocument()
    expect(screen.queryByLabelText('Company')).toBeNull()
    expect(document.querySelector('[aria-hidden="true"] input[name="website"]')).not.toBeNull()
  })

  it('needs a way to contact the person', async () => {
    const user = userEvent.setup()
    renderPublic()
    await user.type(await screen.findByLabelText('Your name'), 'Asha')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/email address or a phone/i)
    expect(st.submitted).toHaveLength(0)
  })

  it('sends the cleaned values with the token and shows the success message', async () => {
    const user = userEvent.setup()
    renderPublic()
    await user.type(await screen.findByLabelText('Your name'), '  Asha ')
    await user.type(screen.getByLabelText('Email'), 'asha@x.com')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Thanks a lot!')).toBeInTheDocument()
    expect(st.submitted[0]).toMatchObject({ name: 'Asha', email: 'asha@x.com', token: 't.k', phone: undefined, website: undefined })
  })

  it('shows the server error and keeps the typed values', async () => {
    st.submitFails = 'Please enter a valid phone number.'
    const user = userEvent.setup()
    renderPublic()
    await user.type(await screen.findByLabelText('Your name'), 'Asha')
    await user.type(screen.getByLabelText('Email'), 'asha@x.com')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('valid phone number')
    expect(screen.getByLabelText('Your name')).toHaveValue('Asha')
  })

  it('shows a friendly page when the form is missing', async () => {
    st.infoFails = true
    renderPublic()
    expect(await screen.findByText('This form isn’t available.')).toBeInTheDocument()
  })
})

describe('manage forms', () => {
  it('shows an empty state', async () => {
    render(wrap(<LeadForms />))
    expect(await screen.findByText('No forms yet')).toBeInTheDocument()
  })

  it('lists forms with counts and the public link', async () => {
    st.forms = [form(), form({ id: 'f2', name: 'Old', is_active: false, slug: 'z'.repeat(32) })]
    render(wrap(<LeadForms />))
    expect(await screen.findByText('Website contact')).toBeInTheDocument()
    expect(screen.getAllByText('3 leads · 1 today')).toHaveLength(2)
    expect(screen.getByText('Paused')).toBeInTheDocument()
    expect(screen.getByLabelText('Public link for Website contact')).toHaveValue('http://app.test/f/abcdefghijklmnopqrstuvwxyz123456')
  })

  it('asks before making a new link', async () => {
    st.forms = [form()]
    const user = userEvent.setup()
    render(wrap(<LeadForms />))
    await user.click(await screen.findByRole('button', { name: /New link/ }))
    expect(st.rotated).toBe(0)
    await user.click(screen.getByRole('button', { name: 'Make new link' }))
    await waitFor(() => expect(st.rotated).toBe(1))
  })
})