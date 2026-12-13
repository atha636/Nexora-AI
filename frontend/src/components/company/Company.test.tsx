import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  role: 'admin' as string,
  org: { id: 'o1', name: 'Acme', brand_color: null as string | null, logo_version: null as number | null, status: 'active' as const },
  calls: [] as unknown[],
  invites: [] as unknown[],
  accepted: null as unknown,
}))
const me = () => ({ id: 'u', email: 'a@x.com', full_name: 'A', role: s.role, role_label: s.role, permissions: permissionsFor(s.role), organization: s.org })

vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  accountApi: {
    updateOrganization: async (b: unknown) => { s.calls.push(['update', b]); return me() },
    uploadLogo: async (f: File) => { s.calls.push(['upload', f.name]); return me() },
    removeLogo: async () => { s.calls.push(['remove']); return me() },
    logoBlob: async () => new Blob(['x']),
  },
  teamApi: {
    invites: async () => s.invites,
    invite: async (email: string, choice: { role: string }) => {
      s.calls.push(['invite', email, choice.role])
      return { id: 'i1', email, role: choice.role, role_label: choice.role, expires_at: '2030-01-01T00:00:00Z', created_at: '2029-01-01T00:00:00Z', link: 'https://app.test/invite/SECRET' }
    },
    revokeInvite: async (id: string) => { s.calls.push(['revoke', id]) },
  },
  rolesApi: { overview: async () => ({ builtin: [], custom: [], catalog: [], you_can_grant_sensitive: true }), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
  invitesApi: {
    info: async (t: string) => {
      if (t === 'bad') throw new Error('nope')
      return { organization_name: 'Acme', email: 'new@x.com', role: 'manager' }
    },
  },
}))
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({
    user: s.role === 'none' ? null : me(),
    can: (r: string) => canFor(s.role)(r),
    acceptInvite: async (t: string, b: unknown) => { s.accepted = [t, b] },
  }),
}))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import AcceptInvite from '../../pages/AcceptInvite'
import CompanyBranding from './CompanyBranding'
import CompanyLogo, { readableOn } from './CompanyLogo'
import { InviteModal, PendingInvites } from './Invites'
import { canFor, permissionsFor } from '../../test/permissions'

const wrap = (ui: React.ReactNode, path = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  s.role = 'admin'
  s.org = { id: 'o1', name: 'Acme', brand_color: null, logo_version: null, status: 'active' as const }
  s.calls = []
  s.invites = []
  s.accepted = null
})

describe('CompanyLogo', () => {
  it('shows the first letter in the brand colour when there is no logo', () => {
    wrap(<CompanyLogo org={{ ...s.org, name: 'zeta Co', brand_color: '#7c3aed' }} />)
    const tile = screen.getByRole('img', { name: 'zeta Co logo' })
    expect(tile).toHaveTextContent('Z')
    expect(tile).toHaveStyle({ background: '#7c3aed' })
  })
  it('picks readable text for light and dark colours', () => {
    expect(readableOn('#ffffff')).toBe('#000000')
    expect(readableOn('#000000')).toBe('#ffffff')
  })
})

describe('CompanyBranding', () => {
  it('saves name and colour together, only when something changed', async () => {
    wrap(<CompanyBranding />)
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await userEvent.click(screen.getByLabelText('Use colour #7c3aed'))
    await userEvent.click(save)
    await waitFor(() => expect(s.calls).toContainEqual(['update', { name: 'Acme', brand_color: '#7c3aed' }]))
  })
  it('refuses a bad hex colour', async () => {
    wrap(<CompanyBranding />)
    await userEvent.type(screen.getByLabelText('Brand colour as hex code'), 'red')
    expect(screen.getByRole('alert')).toHaveTextContent('hex colour')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
  it('uploads a chosen image', async () => {
    wrap(<CompanyBranding />)
    const file = new File(['x'], 'logo.png', { type: 'image/png' })
    await userEvent.upload(screen.getByLabelText('Choose a logo file'), file)
    await waitFor(() => expect(s.calls).toContainEqual(['upload', 'logo.png']))
  })
  it('does not upload an SVG', async () => {
    wrap(<CompanyBranding />)
    const input = screen.getByLabelText('Choose a logo file')
    await userEvent.upload(input, new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }), { applyAccept: false })
    expect(s.calls).toEqual([])
  })
  it('is read-only for people who are not admins', () => {
    s.role = 'employee'
    wrap(<CompanyBranding />)
    expect(screen.queryByLabelText('Choose a logo file')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.getByLabelText('Company name')).toBeDisabled()
  })
  it('can remove an existing logo', async () => {
    s.org.logo_version = 5
    wrap(<CompanyBranding />)
    await userEvent.click(screen.getByRole('button', { name: /Remove/ }))
    await waitFor(() => expect(s.calls).toContainEqual(['remove']))
  })
})

describe('Invites', () => {
  it('creates a link and shows it once to copy', async () => {
    wrap(<InviteModal open onClose={() => {}} />)
    await userEvent.type(screen.getByLabelText('Their email'), 'new@x.com')
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'builtin:manager')
    await userEvent.click(screen.getByRole('button', { name: /Create invite link/ }))
    expect(await screen.findByLabelText('Invitation link')).toHaveValue('https://app.test/invite/SECRET')
    expect(s.calls).toContainEqual(['invite', 'new@x.com', 'manager'])
  })
  it('only the owner can pick the admin role', () => {
    wrap(<InviteModal open onClose={() => {}} />)
    expect(screen.getByRole('option', { name: 'Admin' })).toBeDisabled() // shown, but only the owner can pick it
  })
  it('lists waiting invitations and cancels one', async () => {
    s.invites = [{ id: 'i9', email: 'wait@x.com', role: 'employee', expires_at: '2030-01-01T00:00:00Z', created_at: '2029-01-01T00:00:00Z' }]
    wrap(<PendingInvites />)
    await userEvent.click(await screen.findByLabelText('Cancel invitation for wait@x.com'))
    await waitFor(() => expect(s.calls).toContainEqual(['revoke', 'i9']))
  })
  it('shows nothing to non-admins', () => {
    s.role = 'manager'
    wrap(<PendingInvites />)
    expect(screen.queryByText('Waiting to join')).toBeNull()
  })
})

describe('AcceptInvite', () => {
  const page = (t: string) => wrap(<Routes><Route path="/invite/:token" element={<AcceptInvite />} /><Route path="/dashboard" element={<p>dash</p>} /></Routes>, `/invite/${t}`)

  it('shows the company and role, then joins', async () => {
    s.role = 'none'
    page('good')
    expect(await screen.findByRole('heading', { name: 'Join Acme' })).toBeInTheDocument()
    expect(screen.getByText(/Manager/)).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('new@x.com')
    const join = screen.getByRole('button', { name: 'Join and continue' })
    expect(join).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Your name'), 'Nina')
    await userEvent.type(screen.getByLabelText('Choose a password'), 'supersecret1')
    await userEvent.click(join)
    await waitFor(() => expect(s.accepted).toEqual(['good', { full_name: 'Nina', password: 'supersecret1' }]))
    expect(await screen.findByText('dash')).toBeInTheDocument()
  })
  it('explains a dead link', async () => {
    s.role = 'none'
    page('bad')
    expect(await screen.findByRole('heading', { name: /doesn’t work/ })).toBeInTheDocument()
  })
})