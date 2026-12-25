import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import AuthShell from '../components/auth/AuthShell'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { errorMessage, invitesApi, tokenStore } from '../lib/api'
import { useAuth } from '../lib/auth'
import { titleCase } from '../lib/format'
import { reloadApp } from '../lib/session'
import type { InviteInfo } from '../lib/types'

/** Where an invite link lands: shows who invited you, and lets you choose your name and password. */
export default function AcceptInvite() {
  const { token = '' } = useParams()
  const { user, acceptInvite } = useAuth()
  const navigate = useNavigate()
  const info = useQuery({ queryKey: ['invite', token], queryFn: () => invitesApi.info(token), retry: false })
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Someone already signed in has nothing to create, but may well be joining a second company.
  if (user && (info.isError || (info.data && !info.data.existing_account))) return <Navigate to="/dashboard" replace />

  if (info.isLoading) {
    return (
      <AuthShell title="Checking your invitation…" subtitle="One moment.">
        <p className="text-sm text-slate-400">Loading…</p>
      </AuthShell>
    )
  }
  if (info.isError || !info.data) {
    return (
      <AuthShell title="This link doesn’t work" subtitle="It may have expired, been used already or been cancelled.">
        <p className="text-sm text-slate-400">Ask the person who invited you to send a new link.</p>
        <Link to="/login" className="mt-4 inline-block text-sm text-electric hover:underline">
          Go to sign in
        </Link>
      </AuthShell>
    )
  }

  if (info.data.existing_account) return <JoinCompany token={token} info={info.data} />

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await acceptInvite(token, { full_name: name.trim(), password })
      navigate('/dashboard', { replace: true })
    } catch (err) {
      setError(errorMessage(err, 'Could not create your account.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell title={`Join ${info.data.organization_name}`} subtitle={`You’ve been invited as ${titleCase(info.data.role)}. Choose how you’ll sign in.`}>
      <form onSubmit={onSubmit} className="space-y-4">
        <TextField label="Email" value={info.data.email} readOnly disabled />
        <TextField label="Your name" autoComplete="name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label="Choose a password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy || !name.trim() || password.length < 8}>
          {busy ? 'Joining…' : 'Join and continue'}
        </Button>
      </form>
    </AuthShell>
  )
}

/** The invited address already has an account, so it is joined rather than created: the password proves it. */
function JoinCompany({ token, info }: { token: string; info: InviteInfo }) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [needCode, setNeedCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const res = await invitesApi.join(token, { password, ...(needCode ? { code: code.trim() } : {}) })
      if (res.mfa_required) {
        setNeedCode(true)
      } else if (res.access_token) {
        tokenStore.set(res.access_token)
        reloadApp()
        return
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not join this company.'))
    }
    setBusy(false)
  }

  return (
    <AuthShell title={`Join ${info.organization_name}`} subtitle={`You’ve been invited as ${titleCase(info.role)}. You already have an account, so just confirm it’s you.`}>
      <form onSubmit={onSubmit} className="space-y-4">
        <TextField label="Email" value={info.email} readOnly disabled />
        <TextField label="Your password" type="password" autoComplete="current-password" required maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
        {needCode && (
          <TextField label="Two-factor code" inputMode="numeric" autoComplete="one-time-code" required maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy || !password || (needCode && !code.trim())}>
          {busy ? 'Joining…' : 'Join company'}
        </Button>
      </form>
      <Link to="/forgot-password" className="mt-4 inline-block text-sm text-electric hover:underline">
        Forgot your password?
      </Link>
    </AuthShell>
  )
}