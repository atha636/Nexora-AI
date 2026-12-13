import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import AuthShell from '../components/auth/AuthShell'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'

const schema = z.object({
  email: z.email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
})
type Values = z.infer<typeof schema>

export default function Login() {
  const { user, login, loginWithCode } = useAuth()
  const [mfaToken, setMfaToken] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/dashboard'
  const [serverError, setServerError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) })

  if (user) return <Navigate to={from} replace />

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null)
    try {
      const next = await login(values.email, values.password)
      if (next) setMfaToken(next.mfaToken)
      else navigate(from, { replace: true })
    } catch (e) {
      setServerError(errorMessage(e, 'Could not sign in.'))
    }
  })

  async function submitCode(e: React.FormEvent) {
    e.preventDefault()
    if (!mfaToken || !code.trim()) return
    setServerError(null)
    setBusy(true)
    try {
      await loginWithCode(mfaToken, code.trim())
      navigate(from, { replace: true })
    } catch (err) {
      setServerError(errorMessage(err, 'Could not sign in.'))
    } finally {
      setBusy(false)
    }
  }

  if (mfaToken) {
    return (
      <AuthShell title="Two-factor check" subtitle="Enter the 6-digit code from your authenticator app, or one of your backup codes.">
        <form onSubmit={submitCode} className="space-y-4" noValidate>
          <TextField
            label="Authentication code"
            autoComplete="one-time-code"
            inputMode="text"
            autoFocus
            maxLength={32}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          {serverError && (
            <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {serverError}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy || !code.trim()}>
            {busy ? 'Checking…' : 'Verify and sign in'}
          </Button>
          <button
            type="button"
            className="w-full text-center text-sm text-slate-400 hover:text-electric"
            onClick={() => {
              setMfaToken(null)
              setCode('')
              setServerError(null)
            }}
          >
            Back to sign in
          </button>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your workspace.">
      <form onSubmit={onSubmit} className="max-w-sm space-y-3" noValidate>
        <TextField compact label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <TextField
          compact
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <div className="text-right text-sm">
          <Link to="/forgot-password" className="text-slate-400 hover:text-electric">
            Forgot password?
          </Link>
        </div>
        {serverError && (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {serverError}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-400">
        New to Nexora?{' '}
        <Link to="/signup" className="text-electric hover:underline">
          Create an account
        </Link>
      </p>
    </AuthShell>
  )
}