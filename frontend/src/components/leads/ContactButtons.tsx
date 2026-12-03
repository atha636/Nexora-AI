import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle, Phone } from 'lucide-react'
import { useState } from 'react'
import { contactApi, templatesApi } from '../../lib/api'
import { normalizePhone, telHref, whatsappHref } from '../../lib/contact'
import type { Lead } from '../../lib/types'
import { SelectField } from '../ui/Field'
import { useToast } from '../ui/Toast'

const linkClass =
  'inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/10'

/** Call and WhatsApp shortcuts. Opening one is recorded as contact with the lead. */
export default function ContactButtons({ lead }: { lead: Lead }) {
  const qc = useQueryClient()
  const toast = useToast()
  const digits = normalizePhone(lead.phone)
  const [templateId, setTemplateId] = useState('')
  const templates = useQuery({ queryKey: ['templates'], queryFn: templatesApi.list, enabled: !!digits })
  const waTemplates = (templates.data ?? []).filter((t) => t.kind === 'whatsapp')
  const preview = useQuery({
    queryKey: ['templates', 'render', templateId, lead.id],
    queryFn: () => templatesApi.render(templateId, lead.id),
    enabled: !!digits && !!templateId,
  })
  const log = useMutation({
    mutationFn: (channel: 'call' | 'whatsapp') => contactApi.log(lead.id, channel),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['lead', lead.id] })
      qc.invalidateQueries({ queryKey: ['leads'] })
    },
    onError: () => toast.error('Could not record the contact.'),
  })

  if (!digits) {
    return <p className="text-sm text-slate-500">Add a valid phone number to call or message this lead on WhatsApp.</p>
  }
  const waText = templateId && preview.data ? preview.data.body : undefined
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <a href={telHref(digits)} className={linkClass} onClick={() => log.mutate('call')}>
          <Phone className="size-4" aria-hidden /> Call
        </a>
        <a href={whatsappHref(digits, waText)} target="_blank" rel="noopener noreferrer" className={linkClass} onClick={() => log.mutate('whatsapp')}>
          <MessageCircle className="size-4 text-emerald-400" aria-hidden /> WhatsApp
        </a>
      </div>
      {waTemplates.length > 0 && (
        <SelectField label="WhatsApp message" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
          <option value="">Start with an empty chat</option>
          {waTemplates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
      )}
    </div>
  )
}