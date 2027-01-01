import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import AuthShell from '../components/auth/AuthShell'
import { authApi, errorMessage } from '../lib/api'

export default function VerifyEmail() {
  const token = useSearchParams()[0].get('token') ?? ''
  const queryClient = useQueryClient()
  // A query, not an effect: React's double-run in development would otherwise post the link twice.
  const check = useQuery({
    queryKey: ['verify-email', token],
    queryFn: () => authApi.verifyEmail(token),
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
  })

  useEffect(() => {
    if (check.isSuccess) void queryClient.invalidateQueries({ queryKey: ['me'] })
  }, [check.isSuccess, queryClient])

  return (
    <AuthShell title="Confirm your email" subtitle="One step so we know the address is yours.">
      {!token ? (
        <p role="alert" className="text-sm text-red-300">This link is missing its token. Ask for a new one from inside Nexora.</p>
      ) : check.isError ? (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {errorMessage(check.error, 'Could not confirm your email.')}
        </p>
      ) : check.isSuccess ? (
        <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">Your email is confirmed.</p>
      ) : (
        <p role="status" className="text-sm text-slate-400">Checking your link…</p>
      )}
      <p className="mt-4 text-sm">
        <Link to="/dashboard" className="text-brand underline">Continue to Nexora</Link>
      </p>
    </AuthShell>
  )
}
