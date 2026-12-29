import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { accountApi, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { Button } from '../ui/Button'
import { TextField } from '../ui/Field'
import { useToast } from '../ui/Toast'
import CompanyLogo from './CompanyLogo'

const PRESETS = ['#2fcb8b', '#3b82f6', '#7c3aed', '#ec4899', '#f59e0b', '#ef4444', '#14b8a6', '#64748b']
const MAX_BYTES = 1024 * 1024
const HEX = /^#[0-9a-fA-F]{6}$/

/** Company name, logo and colour. Everyone sees it; only admins can change it. */
export default function CompanyBranding() {
  const { user, can } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const org = user!.organization
  const editable = can('settings.manage')
  const [name, setName] = useState(org.name)
  const [color, setColor] = useState(org.brand_color ?? '')
  const colorOk = color === '' || HEX.test(color)

  const done = (msg: string) => (me: Awaited<ReturnType<typeof accountApi.updateOrganization>>) => {
    qc.setQueryData(['me'], me)
    toast.success(msg)
  }
  const save = useMutation({
    mutationFn: () => accountApi.updateOrganization({ name: name.trim(), brand_color: color }),
    onSuccess: done('Company details saved'),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const upload = useMutation({
    mutationFn: (f: File) => accountApi.uploadLogo(f),
    onSuccess: done('Logo updated'),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: accountApi.removeLogo,
    onSuccess: done('Logo removed'),
    onError: (e) => toast.error(errorMessage(e)),
  })

  const pick = (f: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '' // allow choosing the same file again
    if (!f) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) return toast.error('Use a PNG, JPG or WebP image.')
    if (f.size > MAX_BYTES) return toast.error('The logo must be 1 MB or smaller.')
    upload.mutate(f)
  }

  const preview = { ...org, name: name.trim() || org.name, brand_color: HEX.test(color) ? color : null }
  const dirty = name.trim() !== org.name || color.toLowerCase() !== (org.brand_color ?? '')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <CompanyLogo org={preview} size={72} className="border border-line" />
        <div className="space-y-2">
          <p className="text-sm text-slate-400">
            {org.logo_version !== null ? 'Shown in the sidebar for everyone in your company.' : 'No logo yet. The first letter of your company name is used.'}
          </p>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                aria-label="Choose a logo file"
                onChange={(e) => pick(e.target.files?.[0])}
              />
              <Button type="button" variant="outline" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
                <ImagePlus className="h-4 w-4" aria-hidden /> {upload.isPending ? 'Uploading…' : org.logo_version !== null ? 'Replace logo' : 'Upload logo'}
              </Button>
              {org.logo_version !== null && (
                <Button type="button" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>
                  <Trash2 className="h-4 w-4" aria-hidden /> Remove
                </Button>
              )}
            </div>
          )}
          <p className="text-xs text-slate-500">PNG, JPG or WebP, up to 1 MB. Square images look best.</p>
        </div>
      </div>

      <form
        className="grid max-w-md gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          if (name.trim() && colorOk) save.mutate()
        }}
      >
        <TextField label="Company name" value={name} maxLength={120} disabled={!editable} onChange={(e) => setName(e.target.value)} />
        <fieldset disabled={!editable}>
          <legend className="mb-1.5 text-sm font-medium text-slate-300">Brand colour</legend>
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Use colour ${c}`}
                aria-pressed={color.toLowerCase() === c}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full border-2 transition ${color.toLowerCase() === c ? 'border-white' : 'border-transparent'}`}
                style={{ background: c }}
              />
            ))}
            <input
              aria-label="Brand colour as hex code"
              value={color}
              maxLength={7}
              placeholder="#2fcb8b"
              onChange={(e) => setColor(e.target.value.trim())}
              className="w-28 rounded-lg border border-line bg-navy-950 px-2 py-1.5 text-sm"
            />
          </div>
          {!colorOk && <p role="alert" className="mt-1 text-xs text-red-400">Use a hex colour like #7c3aed.</p>}
          <p className="mt-1 text-xs text-slate-500">Used for your logo tile when there is no logo.</p>
        </fieldset>
        {editable ? (
          <div>
            <Button type="submit" disabled={save.isPending || !name.trim() || !colorOk || !dirty}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Only admins can change the company profile.</p>
        )}
      </form>
    </div>
  )
}
