import { describe, expect, it } from 'vitest'
import { dateForDays, dueFromDays, localInputToIso, nextHour, toLocalInput, whenLabel } from './meetings'

describe('meetings helpers', () => {
  it('formats and parses the datetime-local value in the same zone', () => {
    const d = new Date(2027, 0, 5, 9, 7)
    expect(toLocalInput(d)).toBe('2027-01-05T09:07')
    expect(new Date(localInputToIso('2027-01-05T09:07')!).getTime()).toBe(d.getTime())
  })
  it('rejects text that is not a date', () => {
    expect(localInputToIso('')).toBeNull()
    expect(localInputToIso('soon')).toBeNull()
  })
  it('suggests the next whole hour, rolling over midnight', () => {
    expect(nextHour(new Date(2027, 0, 5, 9, 40))).toBe('2027-01-05T10:00')
    expect(nextHour(new Date(2027, 0, 5, 23, 10))).toBe('2027-01-06T00:00')
  })
  it('turns "in N days" into a date and an end-of-day moment', () => {
    const from = new Date(2027, 0, 30, 10, 0)
    expect(dateForDays(3, from)).toBe('2027-02-02')
    expect(dateForDays(null, from)).toBe('')
    const due = new Date(dueFromDays(0, from)!)
    expect([due.getFullYear(), due.getMonth(), due.getDate(), due.getHours()]).toEqual([2027, 0, 30, 23])
    expect(dueFromDays(null, from)).toBeNull()
  })
  it('describes when a meeting is', () => {
    expect(whenLabel(new Date(2027, 0, 5, 15, 30).toISOString(), 45)).toContain('45 min')
  })
})