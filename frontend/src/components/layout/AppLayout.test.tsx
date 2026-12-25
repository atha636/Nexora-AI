import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({ perms: [] as string[], platform: false, pending: 0 }))

vi.mock('../../lib/api', () => ({
  approvalsApi: { list: async () => ({ pending: s.pending, items: [] }) },
  tasksApi: { summary: async () => ({ overdue: 0, open: 3 }) },
  accountApi: { logoBlob: async () => null },
}))
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({
    user: {
      full_name: 'Olivia Owner',
      role_label: 'Owner',
      is_platform_admin: s.platform,
      support: null,
      organization: { id: 'o', name: 'Acme Realty', logo_version: null, brand_color: null, status: 'active' },
    },
    can: (p: string) => s.perms.includes(p),
    logout: () => {},
  }),
}))
vi.mock('./ProductTour', () => ({ default: () => null }))
vi.mock('./CompanySwitcher', () => ({ default: () => null }))
vi.mock('./CommandPalette', () => ({ default: () => null }))
vi.mock('./NotificationBell', () => ({ default: () => null }))
vi.mock('../ui/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }))
vi.mock('../ui/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('../platform/SupportBanner', () => ({ default: () => null }))

import AppLayout from './AppLayout'
import { trapTab } from './sidebarUtils'

const show = (path = '/dashboard') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="dashboard" element={<p>dashboard page</p>} />
            <Route path="leads" element={<p>leads page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
const desktop = () => document.getElementById('app-sidebar')!

beforeEach(() => {
  s.perms = []
  s.platform = false
  s.pending = 0
  localStorage.clear()
})

describe('sidebar content', () => {
  it('groups links under headings and hides what the person has no permission for', () => {
    show()
    const nav = within(desktop())
    for (const h of ['Workspace', 'Insights', 'Automation', 'Administration']) expect(nav.getByText(h)).toBeInTheDocument()
    expect(nav.queryByText('Monitoring')).toBeNull() // both of its links need a permission, so the heading goes too
    expect(nav.queryByRole('link', { name: 'Teams' })).toBeNull()
    expect(nav.queryByRole('link', { name: 'Roles' })).toBeNull()
    expect(nav.getByRole('link', { name: 'Settings' })).toBeInTheDocument()
  })

  it('shows permission-gated links to those who hold the permission', () => {
    s.perms = ['teams.manage', 'observability.view']
    show()
    const nav = within(desktop())
    expect(nav.getByRole('link', { name: 'Teams' })).toBeInTheDocument()
    expect(nav.getByText('Monitoring')).toBeInTheDocument()
    expect(nav.queryByRole('link', { name: 'Roles' })).toBeNull()
  })

  it('shows the platform console link only to platform admins', () => {
    const first = show()
    expect(within(desktop()).queryByRole('link', { name: 'Platform console' })).toBeNull()
    first.unmount()
    s.platform = true
    show()
    expect(within(desktop()).getByRole('link', { name: 'Platform console' })).toHaveAttribute('href', '/platform')
  })

  it('shows badges with accessible names', async () => {
    s.pending = 2
    show()
    expect(await within(desktop()).findByLabelText('2 pending')).toBeInTheDocument()
    expect(within(desktop()).getByLabelText('3 open')).toBeInTheDocument()
  })
})

describe('collapsing the desktop sidebar', () => {
  it('toggles between the full sidebar and the icon rail, and remembers the choice', async () => {
    const first = show()
    expect(desktop().className).toContain('w-64')
    const btn = screen.getByRole('button', { name: 'Collapse sidebar' })
    expect(btn).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(btn)
    expect(desktop().className).toContain('w-[68px]')
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
    expect(localStorage.getItem('nexora_sidebar_collapsed')).toBe('1')
    // icon-only links keep their names for screen readers and tooltips
    const crm = within(desktop()).getByRole('link', { name: 'CRM' })
    expect(crm).toHaveAttribute('title', 'CRM')
    expect(within(desktop()).queryByText('Workspace')).toBeNull()
    first.unmount()
    show() // a fresh visit starts collapsed
    expect(desktop().className).toContain('w-[68px]')
    await userEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }))
    expect(desktop().className).toContain('w-64')
    expect(localStorage.getItem('nexora_sidebar_collapsed')).toBe('0')
  })

  it('Ctrl+B collapses it too', () => {
    // jsdom has no matchMedia, so make it say "this is a desktop"
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as never
    show()
    fireEvent.keyDown(document, { key: 'b', ctrlKey: true })
    expect(desktop().className).toContain('w-[68px]')
    fireEvent.keyDown(document, { key: 'b', ctrlKey: true })
    expect(desktop().className).toContain('w-64')
    // @ts-expect-error cleaning up the stub
    delete window.matchMedia
  })

  it('still works when browser storage is blocked', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(desktop().className).toContain('w-[68px]')
    get.mockRestore()
    set.mockRestore()
  })
})

describe('the mobile menu', () => {
  it('opens, moves focus inside, and closes with Escape giving focus back', async () => {
    show()
    expect(screen.queryByRole('dialog')).toBeNull()
    const open = screen.getByRole('button', { name: 'Open menu' })
    await userEvent.click(open)
    const dialog = screen.getByRole('dialog')
    expect(open).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(within(dialog).getAllByRole('button', { name: 'Close menu' }).find((b) => b.hasAttribute('data-autofocus'))).toHaveFocus())
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(open).toHaveFocus())
  })

  it('closes after choosing a link, and by tapping outside', async () => {
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'CRM' }))
    expect(await screen.findByText('leads page')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    await userEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close menu' })[0])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('trapTab', () => {
  it('wraps focus from the last control to the first and back', () => {
    const { container } = render(
      <div onKeyDown={trapTab}>
        <a href="/a">one</a>
        <button>two</button>
      </div>,
    )
    const [a, b] = [container.querySelector('a')!, container.querySelector('button')!]
    b.focus()
    fireEvent.keyDown(b, { key: 'Tab' })
    expect(a).toHaveFocus()
    fireEvent.keyDown(a, { key: 'Tab', shiftKey: true })
    expect(b).toHaveFocus()
  })
})