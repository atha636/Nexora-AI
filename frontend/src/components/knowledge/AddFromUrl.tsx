import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Globe } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import { inputClass } from '../ui/Field'
import { useToast } from '../ui/Toast'
import { documentsApi, errorMessage } from '../../lib/api'
import { normalizeWebAddress } from '../../lib/webaddress'

/** Adds a public web page, PDF, DOCX or text file by its address. Managers only; the server does the safety checks. */
export default function AddFromUrl() {
  const qc = useQueryClient()
  const toast = useToast()
  const [value, setValue] = useState('')
  const [problem, setProblem] = useState('')

  const add = useMutation({
    mutationFn: (url: string) => documentsApi.fromUrl(url),
    onSuccess: () => {
      toast.success('Page added. Processing…')
      setValue('')
      qc.invalidateQueries({ queryKey: ['documents'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (e) => setProblem(errorMessage(e, 'Could not add that address.')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setProblem('')
    const url = normalizeWebAddress(value)
    if (!url) return setProblem('Enter a full web address, like https://example.com/policy.')
    add.mutate(url)
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-line bg-navy-800/40 p-4" noValidate>
      <label htmlFor="doc-url" className="flex items-center gap-2 text-sm font-medium text-slate-200">
        <Globe className="h-4 w-4 text-brand" aria-hidden /> Add from a web address
      </label>
      <p className="mt-0.5 text-xs text-slate-500">A public web page, PDF, DOCX or text file. Private or internal addresses are not allowed.</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          id="doc-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://example.com/refund-policy"
          maxLength={2048}
          value={value}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'doc-url-error' : undefined}
          onChange={(e) => {
            setValue(e.target.value)
            setProblem('')
          }}
          className={`${inputClass} flex-1`}
        />
        <Button type="submit" disabled={!value.trim() || add.isPending}>
          {add.isPending ? 'Fetching…' : 'Add'}
        </Button>
      </div>
      {problem && (
        <p id="doc-url-error" role="alert" className="mt-2 text-sm text-red-400">
          {problem}
        </p>
      )}
    </form>
  )
}