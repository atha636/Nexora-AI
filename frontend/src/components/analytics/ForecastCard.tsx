import { useQuery } from '@tanstack/react-query'
import { Area, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts'
import ChartCard from '../charts/ChartCard'
import { ChartBox, SERIES } from '../charts/Charts'
import { analyticsApi } from '../../lib/api'
import { forecastRows, type ForecastRow } from '../../lib/forecast'
import { formatCurrency, formatCurrencyCompact, formatNumber } from '../../lib/format'

const axis = { tick: { fill: 'var(--chart-muted)', fontSize: 12 }, axisLine: false, tickLine: false } as const

function Tip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: ForecastRow }> }) {
  const r = payload?.[0]?.payload
  if (!active || !r) return null
  const lines = [
    r.actual !== null && `Sold: ${formatCurrency(r.actual)}`,
    r.soFar !== null && `Sold so far this month: ${formatCurrency(r.soFar)}`,
    r.forecast !== null && r.actual === null && `Expected: ${formatCurrency(r.forecast)}`,
    r.range && `Likely range: ${formatCurrency(r.range[0])} to ${formatCurrency(r.range[1])}`,
  ].filter(Boolean) as string[]
  return (
    <div className="rounded-lg border border-line bg-navy-900 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1 font-medium text-slate-200">{r.name}</p>
      {lines.map((l) => (
        <p key={l} className="text-slate-400">
          {l}
        </p>
      ))}
    </div>
  )
}

const confidenceText = { low: 'Low confidence', medium: 'Medium confidence', high: 'High confidence' } as const

/** Revenue so far, the next three months, and what the open pipeline may add. */
export default function ForecastCard() {
  const q = useQuery({ queryKey: ['analytics', 'forecast'], queryFn: analyticsApi.forecast })
  const f = q.data
  const rows = f ? forecastRows(f.points) : []
  return (
    <div className="space-y-4">
      <ChartCard
        title="Revenue forecast"
        subtitle="Solid line: what sold. Dashed line and band: what to expect, with a likely range."
        isLoading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        isEmpty={!!f && !f.enough_data}
        emptyMessage={f?.note ?? ''}
      >
        {f && (
          <>
            <ChartBox>
              <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="name" {...axis} interval="preserveStartEnd" />
                <YAxis {...axis} width={56} tickFormatter={formatCurrencyCompact} />
                <Tooltip content={(p) => <Tip {...(p as Parameters<typeof Tip>[0])} />} />
                <Area dataKey="range" stroke="none" fill={SERIES.orange} fillOpacity={0.15} isAnimationActive={false} connectNulls={false} />
                <Line dataKey="actual" stroke={SERIES.blue} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                <Line dataKey="forecast" stroke={SERIES.orange} strokeWidth={2} strokeDasharray="6 4" dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ChartBox>
            <p className="mt-3 text-sm text-slate-300">
              {f.next_month !== null && (
                <>
                  Expected this month: <b>{formatCurrency(f.next_month)}</b> ·{' '}
                </>
              )}
              {confidenceText[f.confidence]}
              {f.trend_pct !== null && ` · trend ${f.trend_pct > 0 ? '+' : ''}${f.trend_pct}% of an average month, each month`}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {f.method} {f.note}
            </p>
          </>
        )}
      </ChartCard>

      {f && (
        <section aria-label="Pipeline estimate" className="rounded-xl border border-line p-5">
          <h2 className="text-sm font-semibold text-slate-200">What the open pipeline may add</h2>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Open leads</dt>
              <dd className="text-lg font-semibold">{formatNumber(f.pipeline.open_leads)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Deals likely to close</dt>
              <dd className="text-lg font-semibold">{f.pipeline.expected_deals}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Estimated revenue</dt>
              <dd className="text-lg font-semibold">{formatCurrency(f.pipeline.expected_revenue)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-slate-500">
            An estimate, not a promise: {f.pipeline.win_rate_pct}% base win rate from {f.pipeline.win_rate_basis}, raised for better-scored leads and lowered for weaker ones, times an average deal of {formatCurrency(f.pipeline.avg_deal)}.
          </p>
        </section>
      )}
    </div>
  )
}