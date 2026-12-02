import { formatCurrency, formatNumber } from './format'
import type { Goal, GoalMetric, GoalStatus } from './types'

export function currentMonth(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const idx = y * 12 + (m - 1) + delta
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`
}

/** "2026-12" -> "December 2026" (months are UTC, like every monthly figure in the app). */
export function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export const formatGoalValue = (metric: GoalMetric, n: number) => (metric === 'revenue' ? formatCurrency(n) : `${formatNumber(n)} deal${n === 1 ? '' : 's'}`)

/** A pace line can be fractional for deals (5.6 deals); show one decimal instead of 0.0933. */
export const formatPace = (metric: GoalMetric, n: number) => (metric === 'revenue' ? formatCurrency(n) : `${Math.round(n * 10) / 10} deals`)

export const metricLabel = (m: GoalMetric) => (m === 'revenue' ? 'Revenue' : 'Deals closed')

export const STATUS: Record<GoalStatus, { label: string; cls: string }> = {
  achieved: { label: 'Goal reached', cls: 'bg-emerald-400/15 text-emerald-300' },
  on_track: { label: 'On track', cls: 'bg-electric/15 text-electric' },
  behind: { label: 'Behind pace', cls: 'bg-amber-400/15 text-amber-300' },
  missed: { label: 'Missed', cls: 'bg-red-500/15 text-red-300' },
  upcoming: { label: 'Upcoming', cls: 'bg-slate-500/20 text-slate-400' },
}

/** One plain sentence about where a goal stands. */
export function goalSentence(g: Goal): string {
  const left = formatGoalValue(g.metric, g.remaining)
  switch (g.status) {
    case 'achieved':
      return g.pct > 100 ? `${Math.round(g.pct - 100)}% over target.` : 'Target reached.'
    case 'missed':
      return `Finished ${left} short.`
    case 'upcoming':
      return 'This month has not started yet.'
    default: {
      const days = g.days_left === null ? '' : ` with ${g.days_left} day${g.days_left === 1 ? '' : 's'} left`
      return `${left} to go${days}.`
    }
  }
}