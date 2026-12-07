import { useMutation } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../ui/Button'
import { SelectField, TextField } from '../ui/Field'
import { useToast } from '../ui/Toast'
import { auditApi, errorMessage } from '../../lib/api'
import { saveBlob } from '../../lib/download'

const day = (d: Date) => d.toISOString().slice(0, 10)
const AREAS = [
  ['', 'Everything'],
  ['auth', 'Sign-ins and security'],
  ['member', 'Team changes'],
  ['lead', 'Leads'],
  ['approval', 'Approvals'],
  ['audit', 'Audit exports'],
] as const

/** Admins and owners download the organization's audit trail as a spreadsheet. */
export default function AuditExport() {
  const toast = useToast()
  const [since, setSince] = useState(() => day(new Date(Date.now() - 90 * 864e5)))
  const [until, setUntil] = useState(() => day(new Date()))
  const [action, setAction] = useState('')
  const bad = !since || !until || since > until
  const run = useMutation({
    mutationFn: () => auditApi.exportCsv({ since, until, action: action || undefined }),
    onSuccess: ({ blob, name, truncated }) => {
      saveBlob(blob, name)
      if (truncated) toast.error('This export hit the 50,000-row limit. Pick a shorter date range to get everything.')
      else toast.success('Audit log downloaded')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="From" type="date" value={since} max={until || undefined} onChange={(e) => setSince(e.target.value)} />
        <TextField label="To" type="date" value={until} min={since || undefined} onChange={(e) => setUntil(e.target.value)} />
        <SelectField label="What" value={action} onChange={(e) => setAction(e.target.value)}>
          {AREAS.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </SelectField>
      </div>
      {bad && since && until && <p role="alert" className="mt-2 text-xs text-red-400">“From” must not be after “To”.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button onClick={() => run.mutate()} disabled={bad || run.isPending}>
          <Download className="size-4" aria-hidden /> {run.isPending ? 'Preparing…' : 'Download CSV'}
        </Button>
        <p className="text-xs text-slate-500">Up to one year and 50,000 rows at a time. Each export is itself recorded in the audit trail.</p>
      </div>
    </div>
  )
}