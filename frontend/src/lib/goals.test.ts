import { describe, expect, it } from 'vitest'
import { currentMonth, formatPace, goalSentence, monthTitle, shiftMonth } from './goals'
import type { Goal } from './types'

const goal = (o: Partial<Goal> = {}): Goal => ({
  id: 'g', month: '2026-11', metric: 'revenue', target: 1000, salesperson_id: null, salesperson_name: null, actual: 400, pct: 40,
  remaining: 600, status: 'behind', expected_by_now: 500, projected: 800, days_left: 12, can_edit: true, ...o,
})

describe('goal helpers', () => {
  it('moves between months across year ends', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-05', 0)).toBe('2026-05')
  })
  it('uses UTC for the current month, like the server', () => {
    expect(currentMonth(new Date(Date.UTC(2026, 11, 31, 23, 59)))).toBe('2026-12')
    expect(currentMonth(new Date(Date.UTC(2027, 0, 1, 0, 0)))).toBe('2027-01')
  })
  it('titles a month', () => {
    expect(monthTitle('2026-12')).toMatch(/2026/)
  })
  it('rounds a deals pace line', () => {
    expect(formatPace('deals', 0.0933)).toBe('0.1 deals')
    expect(formatPace('deals', 5.64)).toBe('5.6 deals')
    expect(formatPace('revenue', 1500)).toMatch(/1,500/)
  })
  it('describes where a goal stands', () => {
    expect(goalSentence(goal())).toContain('to go with 12 days left')
    expect(goalSentence(goal({ days_left: 1 }))).toContain('1 day left')
    expect(goalSentence(goal({ status: 'achieved', pct: 125 }))).toBe('25% over target.')
    expect(goalSentence(goal({ status: 'achieved', pct: 100 }))).toBe('Target reached.')
    expect(goalSentence(goal({ status: 'missed' }))).toContain('short')
    expect(goalSentence(goal({ status: 'upcoming' }))).toContain('not started')
    expect(goalSentence(goal({ metric: 'deals', remaining: 3, days_left: null }))).toBe('3 deals to go.')
  })
})