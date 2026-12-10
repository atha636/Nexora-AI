import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Link2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { errorMessage, teamApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { titleCase } from '../../lib/format'
import type { InviteCreated, Role } from '../../lib/types'
import { Button } from '../ui/Button'
import { SelectField, TextField } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'

const ASSIGNABLE: Exclude<Role, 'owner'>[] = ['admin', 'manager', 'employee']

export function InviteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Exclude<Role, 'owner'>>('employee')
  const [created, setCreated] = useState<InviteCreated | null>(null)
  const [copied, setCopied] = useState(false)
  const roles = user?.role === 'owner' ? ASSIGNABLE : ASSIGNABLE.filter((r) => r !== 'admin')

  const invite = useMutation({
    mutationFn: () => teamApi.invite(email.trim(), role),
    onSuccess: (inv) => {
      setCreated(inv)
      qc.invalidateQueries({ queryKey: ['invites'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const close = () => {
    setEmail('')
    setRole('employee')
    setCreated(null)
    setCopied(false)
    onClose()
  }
  const copy = async () => {
    if (!created) return
    try {
      await navigator.clipboard.writeText(created.link)
      setCopied(true)
    } catch {
      toast.error('Copy failed. Select the link and copy it by hand.')
    }
  }

  return (
    <Modal open={open} title={created ? 'Invitation ready' : 'Invite a teammate'} onClose={close}>
      {created ? (
        <div className="grid gap-3">
          <p className="text-sm text-slate-300">
            Send this link to <strong>{created.email}</strong>. It works once and expires in 7 days. Nexora doesn&apos;t email it for you, and it is only shown now.
          </p>
          <input readOnly aria-label="Invitation link" value={created.link} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-lg border border-line bg-navy-950 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Done
            </Button>
            <Button type="button" onClick={copy}>
              {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied ? 'Copied' : 'Copy link'}
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            invite.mutate()
          }}
        >
          <TextField label="Their email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <SelectField label="Role" value={role} onChange={(e) => setRole(e.target.value as Exclude<Role, 'owner'>)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </SelectField>
          <p className="text-xs text-slate-500">They choose their own name and password, so you never handle a password.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={invite.isPending || !email.trim()}>
              <Link2 className="h-4 w-4" aria-hidden /> {invite.isPending ? 'Creating…' : 'Create invite link'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

/** Invitations that haven't been used yet, each with a cancel button. Admins only. */
export function PendingInvites() {
  const { can, user } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const admin = can('admin')
  const q = useQuery({ queryKey: ['invites'], queryFn: teamApi.invites, enabled: admin })
  const revoke = useMutation({
    mutationFn: (id: string) => teamApi.revokeInvite(id),
    onSuccess: () => {
      toast.success('Invitation cancelled')
      qc.invalidateQueries({ queryKey: ['invites'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  if (!admin || !q.data || q.data.length === 0) return null
  return (
    <div className="mt-5">
      <h3 className="text-sm font-medium text-slate-300">Waiting to join</h3>
      <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
        {q.data.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{i.email}</p>
              <p className="text-xs text-slate-500">
                {titleCase(i.role)} · expires {new Date(i.expires_at).toLocaleDateString()}
              </p>
            </div>
            {(i.role !== 'admin' || user?.role === 'owner') && (
              <button
                aria-label={`Cancel invitation for ${i.email}`}
                title="Cancel invitation"
                onClick={() => revoke.mutate(i.id)}
                className="rounded-md p-2 text-slate-500 hover:bg-navy-700 hover:text-red-400"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}