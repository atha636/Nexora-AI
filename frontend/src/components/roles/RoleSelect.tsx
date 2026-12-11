import { useQuery } from '@tanstack/react-query'
import { rolesApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { titleCase } from '../../lib/format'
import type { RoleChoice, RoleOverview } from '../../lib/types'

/** The company's custom roles (and the permission list), for anyone who manages people or roles. */
export function useRoleOverview() {
  const { can } = useAuth()
  return useQuery({
    queryKey: ['roles'],
    queryFn: rolesApi.overview,
    enabled: can('roles.manage') || can('team.manage'),
    staleTime: 30_000,
  })
}

export const choiceToValue = (c: RoleChoice) => ('custom_role_id' in c ? `custom:${c.custom_role_id}` : `builtin:${c.role}`)

export function valueToChoice(v: string): RoleChoice {
  return v.startsWith('custom:')
    ? { custom_role_id: v.slice('custom:'.length) }
    : { role: v.slice('builtin:'.length) as 'admin' | 'manager' | 'employee' }
}

export const memberValue = (m: { role: string; custom_role_id: string | null }) =>
  m.custom_role_id ? `custom:${m.custom_role_id}` : `builtin:${m.role}`

/** <option>s for a role dropdown. Mirrors the server's rules so people aren't offered what will be refused:
 *  only the owner makes admins, and you can't hand out powers you don't have. The server still enforces all of it. */
export default function RoleOptions({ overview }: { overview: RoleOverview | undefined }) {
  const { user } = useAuth()
  const owner = user?.role === 'owner'
  const mine = new Set(user?.permissions ?? [])
  const sensitive = new Set(overview?.catalog.filter((p) => p.sensitive).map((p) => p.key))
  const allowed = (perms: string[]) => perms.every((k) => (owner || mine.has(k)) && (owner || !sensitive.has(k)))
  const builtin = (overview?.builtin ?? []).filter((b) => b.key !== 'owner')
  const fallback = (['employee', 'manager', 'admin'] as const).map((k) => ({ key: k, permissions: [] as string[] }))
  return (
    <>
      <optgroup label="Built-in roles">
        {(builtin.length ? builtin : fallback).map((b) => (
          <option key={b.key} value={`builtin:${b.key}`} disabled={b.key === 'admin' ? !owner : !allowed(b.permissions)}>
            {titleCase(b.key)}
          </option>
        ))}
      </optgroup>
      {(overview?.custom.length ?? 0) > 0 && (
        <optgroup label="Custom roles">
          {overview!.custom.map((r) => (
            <option key={r.id} value={`custom:${r.id}`} disabled={!allowed(r.permissions)}>
              {r.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  )
}