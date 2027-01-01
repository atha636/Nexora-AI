import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  role: 'admin' as string,
  calls: [] as string[],
}))
const team = [
  { id: 'me', email: 'me@x.com', full_name: 'Me Myself', role: 'admin' },
  { id: 'o', email: 'o@x.com', full_name: 'Olivia Owner', role: 'owner' },
  { id: 'a2', email: 'a2@x.com', full_name: 'Other Admin', role: 'admin' },
  { id: 'e', email: 'e@x.com', full_name: 'Eve Employee', role: 'employee' },
]
vi.mock('../lib/api', () => ({
  errorMessage: (e: unknown) => String(e),
  planApi: { usage: async () => ({ plan: 'free', plan_label: 'Free', usage: { members: { used: 1, limit: 10, overridden: false }, leads: { used: 0, limit: 1000, overridden: false }, documents: { used: 0, limit: 25, overridden: false } } }), supportAccess: async () => [] },
  authApi: { team: async () => team, signOutOthers: async () => { s.calls.push('signout'); return { access_token: 't' } } },
  rolesApi: { overview: async () => ({ builtin: [], custom: [], catalog: [], you_can_grant_sensitive: true }), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
  accountApi: { updateProfile: vi.fn(), changePassword: vi.fn(), renameOrganization: vi.fn(), updateOrganization: vi.fn(), uploadLogo: vi.fn(), removeLogo: vi.fn(), logoBlob: vi.fn() },
  teamApi: {
    add: vi.fn(),
    invites: async () => [],
    invite: vi.fn(),
    revokeInvite: vi.fn(),
    changeRole: async (id: string, choice: { role?: string; custom_role_id?: string }) => { s.calls.push(`role:${id}:${choice.role ?? choice.custom_role_id}`); return { ...team[3], role: choice.role ?? 'employee' } },
    remove: async (id: string) => { s.calls.push(`remove:${id}`) },
    resetTwoFactor: async (id: string) => { s.calls.push(`reset2fa:${id}`) },
  },
  twoFactorApi: { status: async () => ({ enabled: false, backup_codes_left: 0 }) },
  auditApi: { exportCsv: async () => ({ blob: new Blob(), name: 'x.csv', truncated: false }) },
}))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    user: { id: 'me', email: 'me@x.com', full_name: 'Me Myself', role: s.role, role_label: s.role, permissions: permissionsFor(s.role), organization: { id: 'org', name: 'Acme', brand_color: null, logo_version: null } },
    can: (r: string) => canFor(s.role)(r),
  }),
}))
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import Settings from './Settings'
import { MemoryRouter } from 'react-router-dom'
import { canFor, permissionsFor } from '../test/permissions'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    </QueryClientProvider>,
  )

describe('Settings', () => {
  beforeEach(() => { s.calls = []; s.role = 'admin' })

  it('lets an admin manage only the people the server allows', async () => {
    setup()
    expect(await screen.findByText('Eve Employee')).toBeInTheDocument()
    expect(screen.getByLabelText('Role for Eve Employee')).toBeInTheDocument()
    expect(screen.queryByLabelText('Role for Olivia Owner')).toBeNull() // owner is fixed
    expect(screen.queryByLabelText('Role for Other Admin')).toBeNull() // only the owner changes admins
    expect(screen.queryByLabelText('Role for Me Myself')).toBeNull() // not yourself
  })

  it('changes a role', async () => {
    setup()
    await userEvent.selectOptions(await screen.findByLabelText('Role for Eve Employee'), 'builtin:manager')
    expect(s.calls).toContain('role:e:manager')
  })

  it('asks before signing other devices out', async () => {
    setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out everywhere else' }))
    expect(s.calls).toEqual([])
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign them out' }))
    expect(s.calls).toContain('signout')
  })

  it('asks before removing someone', async () => {
    setup()
    await userEvent.click(await screen.findByLabelText('Remove Eve Employee'))
    expect(s.calls).toEqual([])
    const dialog = screen.getByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(s.calls).toContain('remove:e')
  })

  it('asks before resetting a teammate\'s two-factor login', async () => {
    setup()
    await userEvent.click(await screen.findByLabelText('Reset two-factor login for Eve Employee'))
    expect(s.calls).toEqual([])
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
    expect(s.calls).toContain('reset2fa:e')
    expect(screen.queryByLabelText('Reset two-factor login for Olivia Owner')).toBeNull()
  })

  it('shows the audit export only to admins', async () => {
    setup()
    expect(await screen.findByRole('button', { name: /Download CSV/ })).toBeInTheDocument()
  })

  it('hides the audit export from managers', async () => {
    s.role = 'manager'
    setup()
    await screen.findByText('Eve Employee')
    expect(screen.queryByRole('button', { name: /Download CSV/ })).toBeNull()
  })

  it('shows employees a read-only team list', async () => {
    s.role = 'employee'
    setup()
    await screen.findByText('Eve Employee')
    expect(screen.queryByRole('button', { name: /Add teammate/ })).toBeNull()
    expect(screen.queryByLabelText('Remove Eve Employee')).toBeNull()
    expect(screen.getByLabelText('Company name')).toBeDisabled()
  })

  it('keeps the password button disabled until the form is valid', async () => {
    setup()
    const btn = screen.getByRole('button', { name: 'Change password' })
    expect(btn).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Current password'), 'oldpassword')
    await userEvent.type(screen.getByLabelText('New password'), 'newpassword1')
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'different')
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument()
    expect(btn).toBeDisabled()
  })
})