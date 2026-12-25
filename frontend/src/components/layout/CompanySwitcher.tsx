import { useMutation, useQuery } from '@tanstack/react-query'
import { Building2 } from 'lucide-react'
import { authApi, errorMessage, tokenStore } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { reloadApp } from '../../lib/session'
import { useToast } from '../ui/Toast'

/** Shown only to people who belong to more than one company. */
export default function CompanySwitcher() {
  const { user } = useAuth()
  const toast = useToast()
  const companies = useQuery({ queryKey: ['companies', user?.id], queryFn: authApi.companies, enabled: !!user && !user.support })
  const change = useMutation({
    mutationFn: (id: string) => authApi.switchCompany(id),
    onSuccess: ({ access_token }) => {
      tokenStore.set(access_token)
      reloadApp()
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not switch company.')),
  })
  const list = companies.data ?? []
  if (list.length < 2) return null

  return (
    <label className="flex min-w-0 items-center gap-1.5 rounded-lg border border-line bg-navy-950 px-2 py-1.5">
      <Building2 className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
      <span className="sr-only">Company</span>
      <select
        className="w-24 min-w-0 truncate bg-transparent text-sm text-slate-200 sm:w-36"
        value={list.find((c) => c.current)?.id ?? ''}
        disabled={change.isPending || change.isSuccess}
        onChange={(e) => change.mutate(e.target.value)}
      >
        {list.map((c) => (
          <option key={c.id} value={c.id} disabled={c.status === 'suspended' && !c.current} className="bg-navy-900">
            {c.name}
            {c.status === 'suspended' ? ' (suspended)' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}