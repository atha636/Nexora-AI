import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { errorMessage } from '../../lib/api'
import { fromDateInput, titleCase, toDateInput } from '../../lib/format'
import { LEAD_PRIORITIES, LEAD_STATUSES, type CustomField, type CustomValue, type Lead, type LeadInput, type Team, type TeamMember } from '../../lib/types'
import { Button } from '../ui/Button'
import { SelectField, TextField } from '../ui/Field'

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  email: z.union([z.literal(''), z.email('Enter a valid email')]),
  phone: z.string().trim().max(30, 'Too long'),
  company: z.string().trim().max(120),
  city: z.string().trim().max(80),
  source: z.string().trim().max(80),
  status: z.enum(['new', 'contacted', 'qualified', 'won', 'lost']),
  priority: z.enum(['low', 'medium', 'high']),
  assigned_to: z.string(),
  team_id: z.string(),
  last_contacted_at: z.string(),
})
type Values = z.infer<typeof schema>

/** Blank boxes clear the value; numbers become numbers; a ticked box is true and an unticked one clears it. */
export function customPayload(fields: CustomField[], values: Record<string, string | boolean>): Record<string, CustomValue | null> {
  const out: Record<string, CustomValue | null> = {}
  for (const f of fields) {
    const v = values[f.key]
    if (f.field_type === 'checkbox') out[f.key] = v === true ? true : null
    else if (typeof v !== 'string' || v.trim() === '') out[f.key] = null
    else if (f.field_type === 'number') out[f.key] = Number(v)
    else out[f.key] = v.trim()
  }
  return out
}

function CustomInput({ field, value, onChange }: { field: CustomField; value: string | boolean; onChange: (v: string | boolean) => void }) {
  if (field.field_type === 'checkbox') {
    return (
      <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-300">
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} /> {field.label}
      </label>
    )
  }
  if (field.field_type === 'select') {
    return (
      <SelectField label={field.label} value={String(value)} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {(field.options ?? []).map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </SelectField>
    )
  }
  return (
    <TextField
      label={field.label}
      type={field.field_type === 'number' ? 'number' : field.field_type === 'date' ? 'date' : 'text'}
      step={field.field_type === 'number' ? 'any' : undefined}
      maxLength={field.field_type === 'text' ? 500 : undefined}
      value={String(value)}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

const orNull = (s: string) => (s.trim() ? s.trim() : null)

export default function LeadForm({
  lead,
  team,
  teams = [],
  fields = [],
  onSubmit,
  onCancel,
}: {
  lead?: Lead
  team: TeamMember[]
  /** The company's teams. When there are none, the Team field is left out. */
  teams?: Team[]
  /** The company's own lead fields. Each one gets an input of the right kind. */
  fields?: CustomField[]
  onSubmit: (input: LeadInput) => Promise<void>
  onCancel: () => void
}) {
  const [serverError, setServerError] = useState<string | null>(null)
  // Custom values are kept as text in the boxes (a checkbox as true/false) and turned into real values on save.
  const [custom, setCustom] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, f.field_type === 'checkbox' ? lead?.custom_data?.[f.key] === true : String(lead?.custom_data?.[f.key] ?? '')])),
  )
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: lead?.name ?? '',
      email: lead?.email ?? '',
      phone: lead?.phone ?? '',
      company: lead?.company ?? '',
      city: lead?.city ?? '',
      source: lead?.source ?? '',
      status: lead?.status ?? 'new',
      priority: lead?.priority ?? 'medium',
      assigned_to: lead?.assigned_to ?? '',
      team_id: lead?.team_id ?? '',
      last_contacted_at: toDateInput(lead?.last_contacted_at),
    },
  })

  const submit = handleSubmit(async (v) => {
    setServerError(null)
    try {
      await onSubmit({
        name: v.name.trim(),
        email: orNull(v.email),
        phone: orNull(v.phone),
        company: orNull(v.company),
        city: orNull(v.city),
        source: orNull(v.source),
        status: v.status,
        priority: v.priority,
        assigned_to: v.assigned_to || null,
        ...(teams.length > 0 ? { team_id: v.team_id || null } : {}),
        last_contacted_at: fromDateInput(v.last_contacted_at),
        ...(fields.length > 0 ? { custom_data: customPayload(fields, custom) } : {}),
      })
    } catch (e) {
      setServerError(errorMessage(e, 'Could not save the lead.'))
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField label="Name *" error={errors.name?.message} {...register('name')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Email" type="email" error={errors.email?.message} {...register('email')} />
        <TextField label="Phone" type="tel" error={errors.phone?.message} {...register('phone')} />
        <TextField label="Company" error={errors.company?.message} {...register('company')} />
        <TextField label="City" error={errors.city?.message} {...register('city')} />
        <TextField label="Source" placeholder="Website, referral…" error={errors.source?.message} {...register('source')} />
        <TextField label="Last contacted" type="date" {...register('last_contacted_at')} />
        <SelectField label="Status" {...register('status')}>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Priority" {...register('priority')}>
          {LEAD_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {titleCase(p)}
            </option>
          ))}
        </SelectField>
      </div>
      <SelectField label="Assigned to" {...register('assigned_to')}>
        <option value="">Unassigned</option>
        {team.map((m) => (
          <option key={m.id} value={m.id}>
            {m.full_name}
          </option>
        ))}
      </SelectField>
      {teams.length > 0 && (
        <SelectField label="Team" {...register('team_id')}>
          <option value="">{lead ? 'No team' : 'Automatic (by your assignment rules)'}</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
      )}

      {fields.length > 0 && (
        <fieldset className="space-y-4 border-t border-line pt-4">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Your company’s fields</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <CustomInput key={f.id} field={f} value={custom[f.key] ?? ''} onChange={(v) => setCustom((c) => ({ ...c, [f.key]: v }))} />
            ))}
          </div>
        </fieldset>
      )}

      {serverError && (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {serverError}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : lead ? 'Save changes' : 'Create lead'}
        </Button>
      </div>
    </form>
  )
}