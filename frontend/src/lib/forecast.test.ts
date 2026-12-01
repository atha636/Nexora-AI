import { describe, expect, it } from 'vitest'
import { forecastRows } from './forecast'
import type { ForecastPoint } from './types'

const p = (month: string, o: Partial<ForecastPoint> = {}): ForecastPoint => ({ month, revenue: null, forecast: null, low: null, high: null, partial: false, ...o })

describe('forecastRows', () => {
  it('joins the lines and keeps the month in progress out of the actual line', () => {
    const rows = forecastRows([
      p('2026-09', { revenue: 100 }),
      p('2026-10', { revenue: 120 }),
      p('2026-11', { revenue: 30, partial: true, forecast: 140, low: 100, high: 180 }),
      p('2026-12', { forecast: 150, low: 100, high: 200 }),
    ])
    expect(rows.map((r) => r.actual)).toEqual([100, 120, null, null])
    expect(rows[1].forecast).toBe(120) // the dashed line starts where the solid one ends
    expect(rows[2]).toMatchObject({ soFar: 30, forecast: 140, range: [100, 180] })
    expect(rows[0].forecast).toBeNull()
  })

  it('leaves history alone when there is no forecast', () => {
    const rows = forecastRows([p('2026-09', { revenue: 100 }), p('2026-10', { revenue: 0 })])
    expect(rows.every((r) => r.forecast === null && r.range === null)).toBe(true)
  })
})