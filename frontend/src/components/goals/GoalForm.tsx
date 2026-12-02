import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import { SelectField, TextField } from '../ui/Field'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { errorMessage, goalsApi } from '../../lib/api'
import { monthTitle } from '../../lib/goals'
import type { Goal, GoalMetric, TeamMember } from '../../lib/types'

/** Create a goal for the month on screen, or change the target of an existing one. */
export default function GoalForm({
  open,
  month,
  editing,
  team,
  onClose,
}: {
  open: boolean
  month: string
  editing: Goal | null
  team: TeamMember[]
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [metric, setMetric] = useState<GoalMetric>('revenue')
  const [who, setWho] = useState('')
  const [target, setTarget] = useState(editing ? String(editing.target) : '')
  const [error, setError] = useState('')

  const save = useMutation({
    mutationFn: (value: number) => (editing ? goalsApi.update(editing.id, value) : goalsApi.create({ month, metric, target: value, salesperson_id: who || null })),
    onSuccess: () => {
      toast.success(editing ? 'Goal updated' : 'Goal set')
      qc.invalidateQueries({ queryKey: ['goals'] })
      onClose()
    },
    onError: (e) => setError(errorMessage(e, 'Could not save the goal.')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const value = Number(target)
    if (!Number.isFinite(value) || value <= 0) return setError('Enter a target greater than 0.')
    setError('')
    save.mutate(value)
  }

  return (
    <Modal open={open} title={editing ? 'Change target' : `Set a goal for ${monthTitle(month)}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {!editing && (
          <>
            <SelectField label="Measure" value={metric} onChange={(e) => setMetric(e.target.value as GoalMetric)}>
              <option value="revenue">Revenue (₹)</option>
              <option value="deals">Deals closed</option>
            </SelectField>
            <SelectField label="For" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Whole team</option>
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </SelectField>
          </>
        )}
        <TextField
          label={editing ? `Target (${editing.metric === 'revenue' ? '₹' : 'deals'})` : metric === 'revenue' ? 'Target (₹)' : 'Target (deals)'}
          type="number"
          inputMode="decimal"
          min="1"
          step="any"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          autoFocus
          error={error}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save goal'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}