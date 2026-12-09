import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { actionText, conditionText } from './FlowDiagram'
import { Button } from '../ui/Button'
import { Card, Skeleton } from '../ui/Card'
import { TextField } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { errorMessage, workflowsApi } from '../../lib/api'
import type { WorkflowTemplate } from '../../lib/types'

function UseTemplateModal({ template, onClose, onCreated }: { template: WorkflowTemplate; onClose: () => void; onCreated: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(template.name)
  const create = useMutation({
    mutationFn: () => workflowsApi.useTemplate(template.id, name.trim() || undefined),
    onSuccess: (w) => {
      toast.success(`“${w.name}” created and switched on.`)
      onCreated()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Modal open title={`Use “${template.name}”`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-300">{template.summary}</p>
        <div className="space-y-2 rounded-lg border border-line bg-navy-950 p-3 text-sm">
          <p className="text-xs uppercase tracking-wide text-slate-500">
            {template.trigger_type === 'lead_created' ? 'Runs automatically when a lead is created' : 'You run this one yourself, on a lead you pick'}
          </p>
          {template.conditions.length > 0 && <p className="text-slate-300">Only when: {template.conditions.map(conditionText).join(' and ')}</p>}
          <ol className="list-decimal space-y-1 pl-4 text-slate-300">
            {template.actions.map((a, i) => {
              const t = actionText(a)
              return <li key={i}>{t.detail ? `${t.title} — ${t.detail}` : t.title}</li>
            })}
          </ol>
        </div>
        <TextField label="Name this workflow" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        <p className="text-xs text-slate-500">It’s created switched on. You can rename, edit or pause it afterwards like any other workflow.</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => create.mutate()} disabled={create.isPending || !name.trim()}>{create.isPending ? 'Creating…' : 'Create workflow'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function TemplateCard({ template, canUse, onUse }: { template: WorkflowTemplate; canUse: boolean; onUse: (t: WorkflowTemplate) => void }) {
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-brand">{template.category}</p>
        <h3 className="mt-0.5 font-medium">{template.name}</h3>
        <p className="mt-1 text-sm text-slate-400">{template.summary}</p>
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        <span className="text-xs text-slate-500">{template.trigger_type === 'lead_created' ? 'Automatic' : 'Run manually'}</span>
        {canUse ? (
          <Button variant="outline" aria-label={`Use template ${template.name}`} onClick={() => onUse(template)}>Use template</Button>
        ) : (
          <span className="text-xs text-slate-500">Ask an admin to use it</span>
        )}
      </div>
    </Card>
  )
}

/** A gallery of ready-made workflows anyone can browse; only an admin can create one from here. */
export default function TemplateGallery({ open, canUse, onClose }: { open: boolean; canUse: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const templates = useQuery({ queryKey: ['workflow-templates'], queryFn: workflowsApi.templates, enabled: open })
  const [picked, setPicked] = useState<WorkflowTemplate | null>(null)
  const [category, setCategory] = useState('')
  const categories = useMemo(() => ['', ...Array.from(new Set((templates.data ?? []).map((t) => t.category)))], [templates.data])
  const shown = (templates.data ?? []).filter((t) => !category || t.category === category)

  return (
    <>
      <Modal open={open && !picked} title="Workflow templates" onClose={onClose}>
        <div className="space-y-4">
          <p className="text-sm text-slate-400">Start from a ready-made automation instead of building one from scratch. Any template that drafts an email still waits for approval before anything is sent.</p>
          {categories.length > 2 && (
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Template category">
              {categories.map((c) => (
                <button
                  key={c || 'all'}
                  role="tab"
                  aria-selected={category === c}
                  onClick={() => setCategory(c)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${category === c ? 'border-electric bg-electric/10 text-white' : 'border-line text-slate-400 hover:bg-navy-700'}`}
                >
                  {c || 'All'}
                </button>
              ))}
            </div>
          )}
          {templates.isLoading && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
            </div>
          )}
          {templates.isError && <p role="alert" className="text-sm text-red-400">{errorMessage(templates.error)}</p>}
          {templates.isSuccess && shown.length === 0 && <p className="text-sm text-slate-400">No templates in this category.</p>}
          <div className="grid max-h-[60vh] gap-3 overflow-y-auto sm:grid-cols-2">
            {shown.map((t) => (
              <TemplateCard key={t.id} template={t} canUse={canUse} onUse={setPicked} />
            ))}
          </div>
        </div>
      </Modal>
      {open && picked && (
        <UseTemplateModal
          template={picked}
          onClose={() => setPicked(null)}
          onCreated={() => {
            setPicked(null)
            qc.invalidateQueries({ queryKey: ['workflows'] })
            onClose()
          }}
        />
      )}
    </>
  )
}