import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { TextField, inputClass } from '../components/ui/Field'
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher'
import { errorMessage, publicFormsApi } from '../lib/api'
import { useT } from '../i18n'

/** The page a visitor sees at /f/<slug>. No sign-in, no app shell. It can also be embedded in another website. */
export default function PublicForm() {
  const { slug = '' } = useParams()
  const { t } = useT()
  const info = useQuery({ queryKey: ['public-form', slug], queryFn: () => publicFormsApi.get(slug), retry: false, refetchOnWindowFocus: false })
  const [v, setV] = useState({ name: '', email: '', phone: '', company: '', city: '', message: '', website: '' })
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const send = useMutation({
    mutationFn: () => {
      const clean = (s: string) => (s.trim() ? s.trim() : undefined)
      return publicFormsApi.submit(slug, {
        name: v.name.trim(), email: clean(v.email), phone: clean(v.phone), company: clean(v.company), city: clean(v.city),
        message: clean(v.message), website: v.website || undefined, token: info.data!.token,
      })
    },
    onSuccess: (r) => setDone(r.message),
    onError: (e) => setError(errorMessage(e)),
  })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }))

  function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!v.name.trim()) return setError(t('pf.name'))
    if (!v.email.trim() && !v.phone.trim()) return setError(t('pf.contactHint'))
    send.mutate()
  }

  return (
    <main className="nx-stagger relative isolate mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
      <div className="nx-ambient !fixed" aria-hidden />
      <div className="mb-2 flex justify-end"><LanguageSwitcher /></div>
      {info.isLoading && <p className="text-sm text-slate-400" role="status">{t('pf.loading')}</p>}
      {info.isError && (
        <div role="alert" className="rounded-xl border border-line bg-navy-900 p-6 text-center">
          <p className="text-slate-200">{t('pf.unavailable')}</p>
          <Button variant="outline" className="mt-4" onClick={() => info.refetch()}>{t('pf.retry')}</Button>
        </div>
      )}
      {info.data && done && (
        <div role="status" className="rounded-xl border border-line bg-navy-900 p-8 text-center">
          <CheckCircle2 className="mx-auto size-10 text-emerald-400" aria-hidden />
          <p className="mt-3 text-lg font-medium">{done}</p>
        </div>
      )}
      {info.data && !done && (
        <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-line bg-navy-900 p-6">
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-500">{info.data.organization_name}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{info.data.title}</h1>
            {info.data.description && <p className="mt-2 whitespace-pre-line text-sm text-slate-400">{info.data.description}</p>}
          </div>
          <TextField label={t('pf.name')} value={v.name} onChange={set('name')} maxLength={120} autoComplete="name" required />
          <TextField label={t('pf.email')} type="email" value={v.email} onChange={set('email')} maxLength={254} autoComplete="email" />
          {info.data.ask_phone && <TextField label={t('pf.phone')} type="tel" value={v.phone} onChange={set('phone')} maxLength={30} autoComplete="tel" />}
          {info.data.ask_company && <TextField label={t('pf.company')} value={v.company} onChange={set('company')} maxLength={120} autoComplete="organization" />}
          {info.data.ask_city && <TextField label={t('pf.city')} value={v.city} onChange={set('city')} maxLength={80} autoComplete="address-level2" />}
          {info.data.ask_message && (
            <div>
              <label htmlFor="pf-message" className="mb-1 block text-sm font-medium text-slate-300">{t('pf.message')}</label>
              <textarea id="pf-message" rows={4} maxLength={1000} value={v.message} onChange={set('message')} className={inputClass} />
            </div>
          )}
          {/* Honeypot: hidden from people and screen readers; bots that fill every field give themselves away. */}
          <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
            <label>Website<input tabIndex={-1} autoComplete="off" name="website" value={v.website} onChange={set('website')} /></label>
          </div>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <Button type="submit" className="w-full" disabled={send.isPending}>{send.isPending ? t('pf.sending') : t('pf.send')}</Button>
          <p className="text-center text-xs text-slate-500">{t('pf.privacy')}</p>
        </form>
      )}
    </main>
  )
}