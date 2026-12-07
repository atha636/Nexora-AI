import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, ShieldCheck } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import { Skeleton } from '../ui/Card'
import { TextField } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { errorMessage, twoFactorApi } from '../../lib/api'
import { saveBlob } from '../../lib/download'
import type { TwoFactorSetup } from '../../lib/types'

/** Draws the otpauth link as a QR code in the browser. The secret never goes to any outside service. */
function QrCode({ value }: { value: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    import('qrcode')
      .then((m) => m.toDataURL(value, { margin: 1, width: 192, errorCorrectionLevel: 'M' }))
      .then((u) => live && setSrc(u))
      .catch(() => live && setSrc(null))
    return () => {
      live = false
    }
  }, [value])
  if (!src) return null
  return <img src={src} alt="QR code for your authenticator app" width={192} height={192} className="rounded-lg bg-white p-2" />
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const text = codes.join('\n')
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-300">
        Save these backup codes somewhere safe, like a password manager. Each works <strong>once</strong>, if you lose your phone. <strong>They won’t be shown again.</strong>
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-navy-950 p-3 font-mono text-sm" aria-label="Backup codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text)
              setCopied(true)
            } catch {
              /* the codes are on screen; they can be selected by hand */
            }
          }}
        >
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="outline" onClick={() => saveBlob(new Blob([`Nexora AI backup codes\n\n${text}\n`], { type: 'text/plain' }), 'nexora-backup-codes.txt')}>
          <Download className="size-4" aria-hidden /> Download
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-300">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4" />
        I have saved my backup codes
      </label>
      <div className="flex justify-end">
        <Button disabled={!saved} onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  )
}

function SetupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reset = () => {
    setPassword('')
    setSetup(null)
    setCode('')
    setCodes(null)
    setError(null)
    onClose()
  }
  const start = useMutation({ mutationFn: () => twoFactorApi.setup(password), onSuccess: (s) => { setSetup(s); setError(null) }, onError: (e) => setError(errorMessage(e)) })
  const confirm = useMutation({
    mutationFn: () => twoFactorApi.enable(code),
    onSuccess: (c) => {
      setCodes(c)
      setError(null)
      qc.invalidateQueries({ queryKey: ['2fa-status'] })
      toast.success('Two-factor login is on')
    },
    onError: (e) => setError(errorMessage(e)),
  })
  return (
    <Modal open={open} title="Turn on two-factor login" onClose={codes ? () => {} : reset}>
      {codes ? (
        <BackupCodes codes={codes} onDone={reset} />
      ) : !setup ? (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (password) start.mutate() }} className="space-y-4">
          <p className="text-sm text-slate-300">You’ll need an authenticator app such as Google Authenticator, Microsoft Authenticator, Authy or 1Password. First, confirm your password.</p>
          <TextField label="Your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={reset}>Cancel</Button>
            <Button type="submit" disabled={!password || start.isPending}>{start.isPending ? 'Checking…' : 'Continue'}</Button>
          </div>
        </form>
      ) : (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (code.trim()) confirm.mutate() }} className="space-y-4">
          <p className="text-sm text-slate-300">1. Scan this code with your authenticator app, or type the key in by hand.</p>
          <div className="flex flex-wrap items-center gap-4">
            <QrCode value={setup.otpauth_uri} />
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Key</p>
              <p className="break-all font-mono text-sm" data-testid="totp-secret">{setup.secret}</p>
            </div>
          </div>
          <p className="text-sm text-slate-300">2. Enter the 6-digit code the app shows now.</p>
          <TextField label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={reset}>Cancel</Button>
            <Button type="submit" disabled={!code.trim() || confirm.isPending}>{confirm.isPending ? 'Checking…' : 'Turn on'}</Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

function ManageModal({ mode, onClose }: { mode: 'disable' | 'codes' | null; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    setPassword('')
    setCode('')
    setCodes(null)
    setError(null)
    onClose()
  }
  const run = useMutation({
    mutationFn: async () => (mode === 'disable' ? (await twoFactorApi.disable(password, code), null) : twoFactorApi.newBackupCodes(password, code)),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ['2fa-status'] })
      if (c) setCodes(c)
      else {
        toast.success('Two-factor login is off')
        close()
      }
    },
    onError: (e) => setError(errorMessage(e)),
  })
  return (
    <Modal open={mode !== null} title={mode === 'disable' ? 'Turn off two-factor login' : 'Make new backup codes'} onClose={codes ? () => {} : close}>
      {codes ? (
        <BackupCodes codes={codes} onDone={close} />
      ) : (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (password && code.trim()) run.mutate() }} className="space-y-4">
          <p className="text-sm text-slate-300">
            {mode === 'disable' ? 'Your account will be protected by your password only.' : 'Your old backup codes stop working.'} Confirm with your password and a current code.
          </p>
          <TextField label="Your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <TextField label="Authenticator or backup code" autoComplete="one-time-code" maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
            <Button type="submit" variant={mode === 'disable' ? 'danger' : 'primary'} disabled={!password || !code.trim() || run.isPending}>
              {run.isPending ? 'Checking…' : mode === 'disable' ? 'Turn off' : 'Make new codes'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

export default function TwoFactorPanel() {
  const status = useQuery({ queryKey: ['2fa-status'], queryFn: twoFactorApi.status })
  const [setting, setSetting] = useState(false)
  const [manage, setManage] = useState<'disable' | 'codes' | null>(null)
  if (status.isLoading) return <Skeleton className="h-16" />
  if (status.isError) return <p role="alert" className="text-sm text-red-400">{errorMessage(status.error)}</p>
  const s = status.data!
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm">
          <ShieldCheck className={`size-5 ${s.enabled ? 'text-emerald-400' : 'text-slate-500'}`} aria-hidden />
          {s.enabled ? <>Two-factor login is <strong>on</strong> · {s.backup_codes_left} backup code{s.backup_codes_left === 1 ? '' : 's'} left</> : 'Two-factor login is off'}
        </p>
        {s.enabled ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setManage('codes')}>New backup codes</Button>
            <Button variant="outline" onClick={() => setManage('disable')}>Turn off</Button>
          </div>
        ) : (
          <Button onClick={() => setSetting(true)}>Turn on</Button>
        )}
      </div>
      {s.enabled && s.backup_codes_left <= 2 && (
        <p role="status" className="mt-3 text-sm text-amber-300">You’re running low on backup codes. Make new ones and keep them safe.</p>
      )}
      <SetupModal open={setting} onClose={() => setSetting(false)} />
      <ManageModal mode={manage} onClose={() => setManage(null)} />
    </div>
  )
}