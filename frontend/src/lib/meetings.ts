import { endOfLocalDay, localDate } from './tasks'

const pad = (n: number) => String(n).padStart(2, '0')

/** yyyy-mm-ddThh:mm in the person's own time zone, what <input type="datetime-local"> uses. */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** A sensible default for a new meeting: the next whole hour. */
export function nextHour(from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate(), from.getHours() + 1, 0)
  return toLocalInput(d)
}

/** What the person typed, as an exact moment (null if it is not a valid date and time). */
export function localInputToIso(value: string): string | null {
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** "due in 2 days" from the AI becomes the end of that day where the person is. */
export function dueFromDays(days: number | null, from = new Date()): string | null {
  return days === null ? null : endOfLocalDay(localDate(days, from))
}

/** The inverse, for the review step: a date input value for a suggested task. */
export function dateForDays(days: number | null, from = new Date()): string {
  return days === null ? '' : localDate(days, from)
}

export function whenLabel(iso: string, minutes: number): string {
  const d = new Date(iso)
  const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${day}, ${time} · ${minutes} min`
}