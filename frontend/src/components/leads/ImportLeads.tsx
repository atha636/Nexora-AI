import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { errorMessage, importApi } from '../../lib/api'
import { saveBlob } from '../../lib/download'
import type { ImportPreview, ImportResult } from '../../lib/types'

const FIELDS: [string, string][] = [
  ['name', 'Name *'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['company', 'Company'],
  ['city', 'City'],
  ['source', 'Source'],
  ['status', 'Status'],
  ['priority', 'Priority'],
  ['assigned_email', 'Assigned to (email)'],
  ['last_contacted_at', 'Last contacted'],
]

const rowTone = { ok: 'text-emerald-400', error: 'text-red-400', duplicate: 'text-amber-400' } as const

/** Three steps: pick a file, check the columns, see the result. Nothing is saved until "Import". */
export default function ImportLeads({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [mapping, setMapping] = useState<Record<string, string | null>>({})
  const [dupes, setDupes] = useState<'skip' | 'import'>('skip')
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')

  const reset = () => {
    setFile(null)
    setPreview(null)
    setMapping({})
    setDupes('skip')
    setResult(null)
    setError('')
  }
  const close = () => {
    reset()
    onClose()
  }

  const check = useMutation({
    mutationFn: ({ f, m }: { f: File; m: Record<string, string | null> }) => importApi.preview(f, m),
    onSuccess: (p) => {
      setPreview(p)
      setMapping(p.mapping)
      setError('')
    },
    onError: (e) => setError(errorMessage(e, 'Could not read that file.')),
  })
  const run = useMutation({
    mutationFn: () => importApi.commit(file as File, mapping, dupes),
    onSuccess: (r) => {
      setResult(r)
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (e) => setError(errorMessage(e, 'The import failed.')),
  })

  const pick = (f: File | undefined) => {
    if (!f) return
    setFile(f)
    setPreview(null)
    setResult(null)
    setError('')
    check.mutate({ f, m: {} })
  }
  const remap = (field: string, column: string) => {
    const next = { ...mapping, [field]: column || null }
    setMapping(next)
    if (file) check.mutate({ f: file, m: next })
  }
  const template = async () => {
    try {
      saveBlob(await importApi.template(), 'nexora-leads-template.csv')
    } catch (e) {
      toast.error(errorMessage(e, 'Could not download the template.'))
    }
  }

  const willCreate = preview ? preview.ok + (dupes === 'import' ? preview.duplicates : 0) : 0

  return (
    <Modal open={open} title="Import leads" onClose={close}>
      {result ? (
        <div className="space-y-4" role="status">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="size-8 text-emerald-400" aria-hidden />
            <div>
              <p className="text-lg font-semibold">
                {result.created} lead{result.created === 1 ? '' : 's'} imported
              </p>
              <p className="text-sm text-muted">
                {result.skipped_duplicates} duplicate{result.skipped_duplicates === 1 ? '' : 's'} skipped · {result.failed} row{result.failed === 1 ? '' : 's'} with problems
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={close}>Done</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx"
              className="sr-only"
              aria-label="Choose a CSV or Excel file"
              onChange={(e) => {
                pick(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <Button variant="outline" onClick={() => input.current?.click()} disabled={check.isPending}>
              <Upload className="size-4" aria-hidden /> {file ? 'Choose another file' : 'Choose a CSV or Excel file'}
            </Button>
            <button type="button" onClick={template} className="inline-flex items-center gap-1 text-sm text-brand underline-offset-2 hover:underline">
              <Download className="size-4" aria-hidden /> Download a template
            </button>
          </div>
          <p className="text-xs text-muted">Up to 1,000 rows and 2 MB per file. .csv and .xlsx only. Nothing is saved until you press Import.</p>

          {file && (
            <p className="flex items-center gap-2 text-sm">
              <FileSpreadsheet className="size-4 text-muted" aria-hidden /> <span className="truncate">{file.name}</span>
              {check.isPending && <span className="text-muted">Checking…</span>}
            </p>
          )}
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
            </p>
          )}

          {preview && (
            <>
              <fieldset className="rounded-lg border border-line p-3">
                <legend className="px-1 text-sm font-medium">Match your columns</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {FIELDS.map(([field, label]) => (
                    <label key={field} className="flex items-center justify-between gap-2 text-sm">
                      <span>{label}</span>
                      <select
                        className="w-44 max-w-[55%] rounded-md border border-line bg-surface px-2 py-1 text-sm"
                        value={mapping[field] ?? ''}
                        onChange={(e) => remap(field, e.target.value)}
                      >
                        <option value="">— skip —</option>
                        {preview.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="grid grid-cols-3 gap-2 text-center text-sm" aria-label="Check results">
                <div className="rounded-lg bg-emerald-500/10 p-2"><b className="block text-lg text-emerald-400">{preview.ok}</b> ready</div>
                <div className="rounded-lg bg-amber-500/10 p-2"><b className="block text-lg text-amber-400">{preview.duplicates}</b> duplicates</div>
                <div className="rounded-lg bg-red-500/10 p-2"><b className="block text-lg text-red-400">{preview.errors}</b> problems</div>
              </div>
              {preview.note && <p className="text-sm text-amber-300">{preview.note}</p>}

              {preview.problems.length > 0 && (
                <ul className="max-h-36 space-y-1 overflow-auto rounded-lg border border-line p-2 text-xs" aria-label="Rows with problems">
                  {preview.problems.map((p) => (
                    <li key={p.row} className={rowTone[p.status]}>
                      Row {p.row}: {p.message}
                    </li>
                  ))}
                </ul>
              )}

              {preview.duplicates > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={dupes === 'import'} onChange={(e) => setDupes(e.target.checked ? 'import' : 'skip')} />
                  Import duplicates anyway
                </label>
              )}

              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[420px] text-left text-xs">
                  <caption className="sr-only">First rows of your file</caption>
                  <thead className="text-muted">
                    <tr>
                      <th className="px-2 py-1">Row</th>
                      <th className="px-2 py-1">Name</th>
                      <th className="px-2 py-1">Email</th>
                      <th className="px-2 py-1">City</th>
                      <th className="px-2 py-1">Check</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.row} className="border-t border-line">
                        <td className="px-2 py-1">{r.row}</td>
                        <td className="px-2 py-1">{r.values.name ?? ''}</td>
                        <td className="px-2 py-1">{r.values.email ?? ''}</td>
                        <td className="px-2 py-1">{r.values.city ?? ''}</td>
                        <td className={`px-2 py-1 ${rowTone[r.status]}`}>{r.status === 'ok' ? 'Ready' : r.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={close}>
                  Cancel
                </Button>
                <Button onClick={() => run.mutate()} disabled={!preview.can_import || willCreate === 0 || run.isPending || check.isPending}>
                  {run.isPending ? 'Importing…' : `Import ${willCreate} lead${willCreate === 1 ? '' : 's'}`}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}