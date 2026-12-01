import { monthLabel } from './format'
import type { ForecastPoint } from './types'

export interface ForecastRow {
  name: string
  month: string
  actual: number | null
  soFar: number | null
  forecast: number | null
  range: [number, number] | null
}

/** Rows for the chart. The month in progress is drawn as a forecast (with what has sold so far in the tooltip),
 *  and the dashed forecast line starts from the last full month so the two lines join. */
export function forecastRows(points: ForecastPoint[]): ForecastRow[] {
  const rows: ForecastRow[] = points.map((p) => ({
    name: monthLabel(p.month),
    month: p.month,
    actual: p.partial ? null : p.revenue,
    soFar: p.partial ? p.revenue : null,
    forecast: p.forecast,
    range: p.low !== null && p.high !== null ? [p.low, p.high] : null,
  }))
  const firstForecast = rows.findIndex((r) => r.forecast !== null)
  if (firstForecast > 0 && rows[firstForecast - 1].actual !== null) rows[firstForecast - 1].forecast = rows[firstForecast - 1].actual
  return rows
}