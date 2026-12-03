import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { emailsApi, errorMessage, templatesApi } from '../../lib/api'
import { titleCase } from '../../lib/format'
import type { EmailDraft } from '../../lib/types'
import { Button } from '../ui/Button'
import { SelectField } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { inputClass } from '../ui/Field'

const nice = (s: string) => titleCase(s.replace(/_/g, ' '))

/** Asks the AI to write an email draft for one lead. Nothing is sent. */
export default function GenerateEmailModal({
  open,
  leadId,
  leadName,
  hasEmail,
  onClose,
  onCreated,
}: {
  open: boolean
  leadId: string
  leadName: string
  hasEmail: boolean
  onClose: () => void
  onCreated: (draft: EmailDraft) => void
}) {
  const queryClient = useQueryClient()
  const meta = useQuery({ queryKey: ['emails', 'meta'], queryFn: emailsApi.meta, enabled: open })
  const [tone, setTone] = useState('friendly')
  const [purpose, setPurpose] = useState('follow_up')
  const [instructions, setInstructions] = useState('')
  const [mode, setMode] = useState<'ai' | 'template'>('ai')
  const [templateId, setTemplateId] = useState('')
  const templates = useQuery({ queryKey: ['templates'], queryFn: templatesApi.list, enabled: open })
  const emailTemplates = (templates.data ?? []).filter((t) => t.kind === 'email')
  const preview = useQuery({
    queryKey: ['templates', 'render', templateId, leadId],
    queryFn: () => templatesApi.render(templateId, leadId),
    enabled: open && mode === 'template' && !!templateId,
  })
  const fromTemplate = useMutation({
    mutationFn: () => emailsApi.fromTemplate(leadId, templateId),
    onSuccess: (draft) => {
      queryClient.invalidateQueries({ queryKey: ['emails'] })
      onCreated(draft)
    },
  })

  const create = useMutation({
    mutationFn: () => emailsApi.create({ lead_id: leadId, tone, purpose, instructions: instructions.trim() || undefined }),
    onSuccess: (draft) => {
      queryClient.invalidateQueries({ queryKey: ['emails'] })
      onCreated(draft)
    },
  })

  return (
    <Modal open={open} title={`Draft an email to ${leadName}`} onClose={onClose}>
      {!hasEmail && (
        <p role="alert" className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          This lead has no email address yet. You can write a draft, but it can't be sent until you add one.
        </p>
      )}
      <div role="tablist" aria-label="How to write the email" className="mb-3 flex gap-2">
        {([['ai', 'Write with AI'], ['template', 'Use a template']] as const).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={mode === key}
            onClick={() => setMode(key)}
            className={`rounded-full border px-3 py-1 text-xs transition ${mode === key ? 'border-electric bg-electric/10 text-white' : 'border-line text-slate-400 hover:bg-navy-700'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'template' ? (
        <div className="space-y-3">
          {templates.isSuccess && emailTemplates.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-4 text-sm text-slate-400">No email templates yet. Add one from the Emails page, under Templates.</p>
          ) : (
            <SelectField label="Template" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">Choose a template…</option>
              {emailTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </SelectField>
          )}
          {templateId && preview.isLoading && <p className="text-sm text-slate-500">Filling in the details…</p>}
          {preview.data && (
            <div className="rounded-lg border border-line p-3 text-sm" aria-label="Preview">
              <p className="font-medium">{preview.data.subject}</p>
              <p className="mt-2 whitespace-pre-wrap text-slate-300">{preview.data.body}</p>
              {preview.data.missing.length > 0 && (
                <p role="status" className="mt-2 text-xs text-amber-300">
                  This lead has no {preview.data.missing.join(' or ')}, so a general phrase was used. You can edit the draft.
                </p>
              )}
            </div>
          )}
          {fromTemplate.isError && (
            <p role="alert" className="text-sm text-red-400">
              {errorMessage(fromTemplate.error, 'Could not create the draft.')}
            </p>
          )}
          <p className="text-xs text-slate-500">The draft is saved for you to review and edit. Nothing is sent until a manager approves it.</p>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose} disabled={fromTemplate.isPending}>
              Cancel
            </Button>
            <Button type="button" disabled={!templateId || !preview.isSuccess || fromTemplate.isPending} onClick={() => fromTemplate.mutate()}>
              {fromTemplate.isPending ? 'Creating…' : 'Create draft'}
            </Button>
          </div>
        </div>
      ) : (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate()
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            {(meta.data?.purposes ?? ['follow_up']).map((p) => (
              <option key={p} value={p}>
                {nice(p)}
              </option>
            ))}
          </SelectField>
          <SelectField label="Tone" value={tone} onChange={(e) => setTone(e.target.value)}>
            {(meta.data?.tones ?? ['friendly']).map((t) => (
              <option key={t} value={t}>
                {nice(t)}
              </option>
            ))}
          </SelectField>
        </div>
        <div>
          <label htmlFor="extra" className="mb-1 block text-sm font-medium text-slate-300">
            Extra instructions (optional)
          </label>
          <textarea
            id="extra"
            rows={2}
            maxLength={300}
            className={inputClass}
            placeholder="e.g. Mention that we can set up a demo next week"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </div>
        <p className="text-xs text-slate-500">The AI writes a draft for you to review and edit. Nothing is sent until a manager approves it.</p>
        {create.isError && (
          <p role="alert" className="text-sm text-red-400">
            {errorMessage(create.error, 'Could not write the draft.')}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={create.isPending}>
            <Sparkles className="h-4 w-4" aria-hidden />
            {create.isPending ? 'Writing…' : 'Write draft'}
          </Button>
        </div>
      </form>
      )}
    </Modal>
  )
}