import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  manage: true,
  scope: 'all' as string,
  calls: [] as unknown[],
  teams: [] as unknown[],
  rules: [] as unknown[],
}))

const team = (id: string, name: string, members: { id: string; full_name: string }[] = [], leads = 0) => ({
  id, name, description: null, members, lead_count: leads, created_at: '2030-01-01T00:00:00Z',
})
const rule = (id: string, name: string, extra: Record<string, unknown> = {}, position = 0) => ({
  id, name, position, is_active: true, city: null, source: null, priority: null, team_id: 't1', team_name: 'Delhi sales', mode: 'team', ...extra,
})

vi.mock('../lib/api', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  authApi: {
    team: async () => [
      { id: 'p1', full_name: 'Asha Rao', role_label: 'Employee' },
      { id: 'p2', full_name: 'Ben Roy', role_label: 'Employee' },
    ],
  },
  teamsApi: {
    list: async () => s.teams,
    create: async (b: unknown) => { s.calls.push(['createTeam', b]); return team('new', 'x') },
    update: async (id: string, b: unknown) => { s.calls.push(['updateTeam', id, b]); return team(id, 'x') },
    setMembers: async (id: string, ids: string[]) => { s.calls.push(['members', id, ids]); return team(id, 'x') },
    remove: async (id: string) => { s.calls.push(['removeTeam', id]) },
  },
  rulesApi: {
    list: async () => s.rules,
    create: async (b: unknown) => { s.calls.push(['createRule', b]); return rule('new', 'x') },
    update: async (id: string, b: unknown) => { s.calls.push(['updateRule', id, b]); return rule(id, 'x') },
    remove: async (id: string) => { s.calls.push(['removeRule', id]) },
    reorder: async (ids: string[]) => { s.calls.push(['reorder', ids]); return s.rules },
    apply: async (dry: boolean) => {
      s.calls.push(['apply', dry])
      return { dry_run: dry, checked: 5, matched: 3, unmatched: 2, by_rule: [{ rule_id: 'r1', name: 'Delhi leads', count: 3 }] }
    },
  },
}))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ user: { id: 'u', role: 'manager', lead_scope: s.scope }, can: (k: string) => (k === 'teams.manage' ? s.manage : false) }),
}))
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import Teams, { describeConditions } from './Teams'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Teams />
    </QueryClientProvider>,
  )

beforeEach(() => {
  s.manage = true
  s.scope = 'all'
  s.calls = []
  s.teams = []
  s.rules = []
})

describe('describeConditions', () => {
  it('reads like a sentence', () => {
    expect(describeConditions({ city: 'Delhi', source: null, priority: 'high' })).toBe('When city is Delhi and priority is High')
    expect(describeConditions({ city: null, source: 'web', priority: null })).toBe('When source contains “web”')
    expect(describeConditions({ city: null, source: null, priority: null })).toBe('Every new lead')
  })
})

describe('Teams page', () => {
  it('invites you to create the first team when there are none', async () => {
    setup()
    expect(await screen.findByText('No teams yet')).toBeInTheDocument()
    expect(screen.getByText(/Make a team first/)).toBeInTheDocument()
  })

  it('creates a team with the chosen members', async () => {
    setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Create the first team' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Team name'), 'Delhi sales')
    await userEvent.click(within(dialog).getByLabelText(/Asha Rao/))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create team' }))
    await waitFor(() => expect(s.calls).toContainEqual(['createTeam', { name: 'Delhi sales', description: undefined, member_ids: ['p1'] }]))
  })

  it('shows teams with members and lead counts, and deletes after confirming', async () => {
    s.teams = [team('t1', 'Delhi sales', [{ id: 'p1', full_name: 'Asha Rao' }], 4)]
    setup()
    expect(await screen.findByText('Delhi sales')).toBeInTheDocument()
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.getByText('4 leads filed here')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Delhi sales' }))
    expect(s.calls).toEqual([]) // nothing happens until confirmed
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(s.calls).toContainEqual(['removeTeam', 't1']))
  })

  it('lists rules in order, explains them in plain words, and reorders', async () => {
    s.teams = [team('t1', 'Delhi sales')]
    s.rules = [rule('r1', 'Delhi leads', { city: 'Delhi', mode: 'balanced' }, 0), rule('r2', 'Hot leads', { priority: 'high' }, 1)]
    setup()
    expect(await screen.findByText(/When city is Delhi/)).toBeInTheDocument()
    expect(screen.getByText(/least busy member/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move Delhi leads up' })).toBeDisabled() // already first
    await userEvent.click(screen.getByRole('button', { name: 'Move Delhi leads down' }))
    await waitFor(() => expect(s.calls).toContainEqual(['reorder', ['r2', 'r1']]))
  })

  it('pauses a rule', async () => {
    s.teams = [team('t1', 'Delhi sales')]
    s.rules = [rule('r1', 'Delhi leads', { city: 'Delhi' })]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Pause Delhi leads' }))
    await waitFor(() => expect(s.calls).toContainEqual(['updateRule', 'r1', { is_active: false }]))
  })

  it('adds a rule and warns when it would match every lead', async () => {
    s.teams = [team('t1', 'Delhi sales')]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /New rule/ }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/matches every new lead/)).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Rule name'), 'Delhi leads')
    await userEvent.type(within(dialog).getByLabelText('is from this city'), 'Delhi')
    expect(within(dialog).queryByText(/matches every new lead/)).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add rule' }))
    await waitFor(() =>
      expect(s.calls).toContainEqual(['createRule', { name: 'Delhi leads', city: 'Delhi', source: null, priority: null, team_id: 't1', mode: 'team' }]),
    )
  })

  it('previews sorting existing leads before changing anything', async () => {
    s.teams = [team('t1', 'Delhi sales')]
    s.rules = [rule('r1', 'Delhi leads', { city: 'Delhi' })]
    setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Check what would happen' }))
    expect(await screen.findByText(/3 match a rule|match a rule/)).toBeInTheDocument()
    expect(s.calls).toEqual([['apply', true]])
    await userEvent.click(screen.getByRole('button', { name: 'Sort 3 leads' }))
    await waitFor(() => expect(s.calls).toContainEqual(['apply', false]))
  })

  it('is read-only for people who cannot manage teams', async () => {
    s.manage = false
    s.teams = [team('t1', 'Delhi sales')]
    setup()
    expect(await screen.findByText('Delhi sales')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /New team/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Assignment rules' })).not.toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/Managers and admins/)
  })

  it('asks for full lead access when the view is limited', async () => {
    s.scope = 'team'
    s.teams = [team('t1', 'Delhi sales')]
    setup()
    expect(await screen.findByRole('note')).toHaveTextContent(/see all leads/)
    expect(screen.queryByRole('button', { name: /New team/ })).not.toBeInTheDocument()
  })
})