// Test helper: the same `can()` the app uses, for a signed-in person with a given built-in role.
// Mirrors the server's built-in permission sets (backend/app/core/permissions.py).
const RANK: Record<string, number> = { employee: 0, manager: 1, admin: 2, owner: 3 }
const MANAGER = new Set([
  'leads.delete', 'leads.import', 'teams.manage', 'forms.manage', 'reports.export', 'goals.manage', 'documents.manage',
  'workflows.run', 'approvals.decide', 'team.view_work', 'observability.view',
])

export const permissionsFor = (role: string): string[] =>
  role === 'admin' || role === 'owner'
    ? [...MANAGER, 'workflows.manage', 'audit.export', 'team.manage', 'roles.manage', 'settings.manage']
    : role === 'manager'
      ? [...MANAGER]
      : []

export function canFor(role: string, extra: string[] = []) {
  const perms = new Set([...permissionsFor(role), ...extra])
  return (what: string) => (what in RANK ? RANK[role] >= RANK[what] : role === 'owner' || perms.has(what))
}