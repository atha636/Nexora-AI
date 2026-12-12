import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  role: 'owner' as string,
  perms: [] as string[],
  calls: [] as unknown[],
  custom: [] as { id: string; name: string; description: string | null; permissions: string[]; lead_scope: string; members: number; created_at: string }[],
  scopeCalls: [] as string[],
}))

const CATALOG = [
  { key: 'leads.delete', label: 'Delete leads', description: 'Delete leads.', group: 'Leads', sensitive: false },
  { key: 'leads.import', label: 'Import leads', description: 'Upload files.', group: 'Leads', sensitive: false },
  { key: 'team.manage', label: 'Manage people', description: 'Invite and remove.', group: 'Administration', sensitive: true },
]
const overview = () => ({
  builtin: [
    { key: 'owner', label: 'Owner', summary: 'Everything.', permissions: CATALOG.map((p) => p.key), members: 1 },
    { key: 'admin', label: 'Admin', summary: 'Almost everything.', permissions: CATALOG.map((p) => p.key), members: 0 },
    { key: 'manager', label: 'Manager', summary: 'Runs the team.', permissions: ['leads.delete', 'leads.import'], members: 2 },
    { key: 'employee', label: 'Employee', summary: 'Works with leads.', permissions: [], members: 3 },
  ],
  custom: s.custom,
  catalog: CATALOG,
  you_can_grant_sensitive: s.role === 'owner',
  employee_lead_scope: 'all',
  your_lead_scope: 'all',
})

vi.mock('../lib/api', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  rolesApi: {
    overview: async () => overview(),
    create: async (b: { name: string; permissions: string[] }) => {
      s.calls.push(['create', b.name, b.permissions])
      const r = { id: 'new1', name: b.name, description: null, permissions: b.permissions, lead_scope: 'all', members: 0, created_at: '2030-01-01T00:00:00Z' }
      s.custom = [...s.custom, r]
      return r
    },
    update: async (id: string, b: { name?: string; permissions?: string[] }) => {
      s.calls.push(['update', id, b.name, b.permissions])
      return s.custom[0]
    },
    remove: async (id: string) => { s.calls.push(['remove', id]) },
    setEmployeeScope: async (scope: string) => { s.scopeCalls.push(scope); return { employee_lead_scope: scope } },
  },
}))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    user: { id: 'u', role: s.role, permissions: s.perms },
    can: (k: string) => s.role === 'owner' || s.perms.includes(k),
  }),
}))
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import Roles from './Roles'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Roles />
      </MemoryRouter>
    </QueryClientProvider>,
  )
const role = (n: string, perms: string[] = [], members = 0, id = 'r1') => ({ id, name: n, description: null, permissions: perms, lead_scope: 'all', members, created_at: '2030-01-01T00:00:00Z' })

beforeEach(() => {
  s.role = 'owner'
  s.perms = []
  s.calls = []
  s.custom = []
  s.scopeCalls = []
})

describe('Roles page', () => {
  it('lists built-in roles with how many people have each, read-only', async () => {
    setup()
    const nav = await screen.findByRole('navigation', { name: 'Roles' })
    expect(within(nav).getByText('Manager')).toBeInTheDocument()
    expect(within(nav).getByText('Employee')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Manager/ })).toBeInTheDocument() // manager is selected first
    expect(screen.getByLabelText('Delete leads')).toBeChecked()
    expect(screen.getByLabelText('Delete leads')).toBeDisabled() // built-in: can't be edited
    expect(screen.getByText(/can.t be edited/)).toBeInTheDocument()
  })

  it('creates a custom role and opens it for editing', async () => {
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /New role/ }))
    await userEvent.type(screen.getByLabelText('Role name'), 'Support agent')
    await userEvent.selectOptions(screen.getByLabelText('Start from'), 'builtin:manager')
    await userEvent.click(screen.getByRole('button', { name: 'Create role' }))
    await waitFor(() => expect(s.calls).toContainEqual(['create', 'Support agent', ['leads.delete', 'leads.import']]))
    expect(await screen.findByLabelText('Role name')).toHaveValue('Support agent')
  })

  it('edits permissions of a custom role and saves only on request', async () => {
    s.custom = [role('Importer', ['leads.import'], 1)]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Importer/ }))
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    await userEvent.click(screen.getByLabelText('Delete leads'))
    expect(save).toBeEnabled()
    await userEvent.click(save)
    await waitFor(() => expect(s.calls).toContainEqual(['update', 'r1', 'Importer', expect.arrayContaining(['leads.import', 'leads.delete'])]))
  })

  it('discard puts the saved permissions back', async () => {
    s.custom = [role('Importer', ['leads.import'], 1)]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Importer/ }))
    await userEvent.click(screen.getByLabelText('Delete leads'))
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(screen.getByLabelText('Delete leads')).not.toBeChecked()
  })

  it('deletes a role after confirming', async () => {
    s.custom = [role('Temp')]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Temp/ }))
    await userEvent.click(screen.getByRole('button', { name: /Delete role/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(s.calls).toContainEqual(['remove', 'r1']))
  })

  it('an admin cannot tick powerful permissions or ones they do not hold', async () => {
    s.role = 'admin'
    s.perms = ['roles.manage', 'leads.import'] // lacks leads.delete and team.manage
    s.custom = [role('Importer', ['leads.import'])]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Importer/ }))
    expect(screen.getByLabelText('Import leads')).toBeEnabled()
    expect(screen.getByLabelText('Delete leads')).toBeDisabled()
    expect(screen.getByText(/don.t have this permission yourself/)).toBeInTheDocument()
    expect(screen.getByLabelText('Manage people')).toBeDisabled()
    expect(screen.getByText('Only the owner can give this')).toBeInTheDocument()
  })

  it('only the owner can change a role that holds powerful permissions', async () => {
    s.role = 'admin'
    s.perms = ['roles.manage', 'leads.import', 'leads.delete', 'team.manage']
    s.custom = [role('People', ['team.manage'])]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /People/ }))
    expect(screen.getByText(/only the owner can change it/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
  })

  it('people who cannot manage roles can look but not change', async () => {
    s.role = 'admin'
    s.perms = ['team.manage'] // may see the page, not edit
    s.custom = [role('Importer', ['leads.import'])]
    setup()
    expect(screen.queryByRole('button', { name: /New role/ })).toBeNull()
    await userEvent.click(await screen.findByRole('button', { name: /Importer/ }))
    expect(screen.getByText(/look but not change/)).toBeInTheDocument()
    expect(screen.getByLabelText('Import leads')).toBeDisabled()
  })

  it('lets the owner choose what the built-in Employee role can see', async () => {
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Employee/ }))
    await userEvent.selectOptions(screen.getByLabelText('Employees see'), 'own')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(s.scopeCalls).toEqual(['own']))
  })

  it('sends the lead view when editing a custom role', async () => {
    s.custom = [role('Trainee', ['leads.import'], 0)]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Trainee/ }))
    await userEvent.selectOptions(screen.getByLabelText('Which leads can they see?'), 'team')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(s.calls.some((c) => (c as unknown[])[0] === 'update')).toBe(true))
  })
})