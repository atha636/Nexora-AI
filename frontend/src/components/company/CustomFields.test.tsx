import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  can: true,
  calls: [] as unknown[],
  fields: [] as unknown[],
}))
const field = (id: string, key: string, label: string, field_type: string, options: string[] | null = null, position = 0) => ({ id, key, label, field_type, options, position })

vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  customFieldsApi: {
    list: async () => s.fields,
    create: async (b: unknown) => { s.calls.push(['create', b]); return field('n', 'x', 'x', 'text') },
    update: async (id: string, b: unknown) => { s.calls.push(['update', id, b]); return field(id, 'x', 'x', 'text') },
    reorder: async (ids: string[]) => { s.calls.push(['reorder', ids]); return s.fields },
    remove: async (id: string) => { s.calls.push(['remove', id]) },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ can: () => s.can }) }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import LeadForm, { customPayload } from '../leads/LeadForm'
import { parseOptions, showCustomValue } from '../../lib/customFields'
import type { CustomField } from '../../lib/types'
import CustomFieldsManager from './CustomFieldsManager'

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const manager = () => render(<QueryClientProvider client={qc()}><CustomFieldsManager /></QueryClientProvider>)

beforeEach(() => {
  s.can = true
  s.calls = []
  s.fields = []
})

describe('helpers', () => {
  it('splits choices on commas and new lines, ignoring blanks and repeats', () => {
    expect(parseOptions('Flat, Villa\nPlot,, flat ')).toEqual(['Flat', 'Villa', 'Plot'])
  })
  it('shows values the way people read them', () => {
    const f = (t: string) => ({ id: '1', key: 'k', label: 'L', field_type: t, options: null, position: 0 }) as CustomField
    expect(showCustomValue(f('checkbox'), true)).toBe('Yes')
    expect(showCustomValue(f('checkbox'), false)).toBe('No')
    expect(showCustomValue(f('number'), 5000000)).toBe((5000000).toLocaleString())
    expect(showCustomValue(f('text'), undefined)).toBe('—')
  })
  it('turns form boxes into real values, clearing blanks', () => {
    const fields = [field('1', 'budget', 'Budget', 'number'), field('2', 'vip', 'VIP', 'checkbox'), field('3', 'notes', 'Notes', 'text'), field('4', 'type', 'Type', 'select', ['A'])] as CustomField[]
    expect(customPayload(fields, { budget: '25', vip: true, notes: '  hi ', type: '' })).toEqual({ budget: 25, vip: true, notes: 'hi', type: null })
    expect(customPayload(fields, { budget: '', vip: false, notes: '', type: 'A' })).toEqual({ budget: null, vip: null, notes: null, type: 'A' })
  })
})

describe('Custom fields manager', () => {
  it('is not shown to people who cannot manage settings', () => {
    s.can = false
    const { container } = manager()
    expect(container).toBeEmptyDOMElement()
  })

  it('lists fields and adds one', async () => {
    s.fields = [field('f1', 'budget', 'Budget', 'number', null, 0)]
    manager()
    expect(await screen.findByText('Budget')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('New field name'), 'Renewal')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'date')
    await userEvent.click(screen.getByRole('button', { name: /Add field/ }))
    await waitFor(() => expect(s.calls).toContainEqual(['create', { label: 'Renewal', field_type: 'date' }]))
  })

  it('needs choices before adding a choice field', async () => {
    manager()
    await userEvent.type(await screen.findByLabelText('New field name'), 'Type')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'select')
    const add = screen.getByRole('button', { name: /Add field/ })
    expect(add).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Choices'), 'Flat, Villa')
    expect(add).toBeEnabled()
    await userEvent.click(add)
    await waitFor(() => expect(s.calls).toContainEqual(['create', { label: 'Type', field_type: 'select', options: ['Flat', 'Villa'] }]))
  })

  it('reorders and deletes after confirming', async () => {
    s.fields = [field('a', 'a', 'Alpha', 'text', null, 0), field('b', 'b', 'Beta', 'text', null, 1)]
    manager()
    await userEvent.click(await screen.findByRole('button', { name: 'Move Beta up' }))
    await waitFor(() => expect(s.calls).toContainEqual(['reorder', ['b', 'a']]))
    expect(screen.getByRole('button', { name: 'Move Alpha up' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(s.calls).toContainEqual(['remove', 'a']))
  })
})

describe('Lead form with custom fields', () => {
  it('shows an input for each field and sends the values with the lead', async () => {
    const onSubmit = vi.fn(async () => {})
    const fields = [field('1', 'budget', 'Budget', 'number'), field('2', 'type', 'Property type', 'select', ['Flat', 'Villa'])] as CustomField[]
    render(<LeadForm team={[]} fields={fields} onSubmit={onSubmit} onCancel={() => {}} />)
    await userEvent.type(screen.getByLabelText('Name *'), 'Asha')
    await userEvent.type(screen.getByLabelText('Budget'), '500')
    await userEvent.selectOptions(screen.getByLabelText('Property type'), 'Villa')
    await userEvent.click(screen.getByRole('button', { name: 'Create lead' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect((onSubmit.mock.calls[0] as unknown[])[0]).toMatchObject({ name: 'Asha', custom_data: { budget: 500, type: 'Villa' } })
  })

  it('fills in existing values when editing and leaves the section out when there are no fields', () => {
    const fields = [field('1', 'budget', 'Budget', 'number')] as CustomField[]
    const lead = { id: 'l', name: 'Asha', custom_data: { budget: 9 } } as never
    const { unmount } = render(<LeadForm lead={lead} team={[]} fields={fields} onSubmit={async () => {}} onCancel={() => {}} />)
    expect(screen.getByLabelText('Budget')).toHaveValue(9)
    unmount()
    render(<LeadForm team={[]} onSubmit={async () => {}} onCancel={() => {}} />)
    expect(screen.queryByText('Your company’s fields')).toBeNull()
  })
})