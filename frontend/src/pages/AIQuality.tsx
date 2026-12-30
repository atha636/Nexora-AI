import { useMotion } from '../lib/motion'
import { useQuery } from '@tanstack/react-query'
import { Gauge, ThumbsUp, Timer, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartBox, ChartEmpty, SERIES } from '../components/charts/Charts'
import { Card, Skeleton } from '../components/ui/Card'
import { errorMessage, qualityApi } from '../lib/api'
import { formatDate, formatNumber } from '../lib/format'

const ms = (n: number | null) => (n == null ? '—' : n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${n}ms`)
const pct = (n: number | null, digits = 0) => (n == null ? '—' : `${(n * 100).toFixed(digits)}%`)
const GRID = 'var(--chart-grid)'
const MUTED = 'var(--chart-muted)'

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Gauge; label: string; value: string; hint?: string }) {
  return (
    <Card>
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <Icon className="h-4 w-4" aria-hidden /> {label}
      </div>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  )
}

const RANGES = [7, 30, 90] as const

export default function AIQuality() {
  const animate = useMotion()
  const [days, setDays] = useState<number>(30)
  const q = useQuery({ queryKey: ['ai-quality', days], queryFn: () => qualityApi.overview(days) })
  const o = q.data

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">AI quality</h1>
          <p className="text-sm text-slate-400">How reliable the assistant is and how people rate its answers. Conversations stay private; ratings point to a trace instead.</p>
        </div>
        <div role="group" aria-label="Time range" className="flex gap-1">
          {RANGES.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={`rounded-full border px-3 py-1 text-xs transition ${days === d ? 'border-electric bg-electric/10 text-white' : 'border-line text-slate-400 hover:bg-navy-700'}`}
            >
              {d} days
            </button>
          ))}
        </div>
      </div>

      {q.isError ? (
        <p role="alert" className="text-sm text-red-300">
          {errorMessage(q.error, 'Could not load AI quality.')}
        </p>
      ) : !o ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : o.runs === 0 && o.up + o.down === 0 ? (
        <Card>
          <p className="py-8 text-center text-sm text-slate-500">No assistant activity in the last {o.days} days. Ask the AI Assistant something, then rate the answer.</p>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat icon={Gauge} label="Success rate" value={pct(o.success_rate, 1)} hint={`${formatNumber(o.runs)} runs`} />
            <Stat
              icon={ThumbsUp}
              label="Answers rated helpful"
              value={pct(o.satisfaction)}
              hint={o.up + o.down === 0 ? 'No ratings yet' : `${o.up} up · ${o.down} down · ${pct(o.feedback_coverage)} of answers rated`}
            />
            <Stat icon={Timer} label="Response time" value={ms(o.p50_ms)} hint={`95% under ${ms(o.p95_ms)}`} />
            <Stat icon={Wrench} label="Tool calls per run" value={o.avg_tool_calls == null ? '—' : o.avg_tool_calls.toFixed(1)} hint={o.avg_tokens ? `${formatNumber(o.avg_tokens)} tokens per run` : undefined} />
          </div>

          <Card>
            <h2 className="mb-1 text-sm font-semibold">Runs and failures per day</h2>
            <p className="mb-3 text-xs text-slate-500">Only days with activity are shown.</p>
            {o.daily.length === 0 ? (
              <div className="h-40">
                <ChartEmpty message="No runs in this period." />
              </div>
            ) : (
              <ChartBox height={220}>
                <BarChart data={o.daily.map((d) => ({ ...d, name: formatDate(d.day) }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: MUTED, fontSize: 12 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fill: MUTED, fontSize: 12 }} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} contentStyle={{ background: 'var(--color-navy-900)', border: '1px solid var(--color-line)', borderRadius: 8, fontSize: 12 }} />
                  <Bar isAnimationActive={animate} dataKey="runs" name="Runs" fill={SERIES.blue} radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar isAnimationActive={animate} dataKey="failed" name="Failed" fill={SERIES.orange} radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ChartBox>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 text-sm font-semibold">Tool reliability</h2>
              {o.tools.length === 0 ? (
                <p className="text-sm text-slate-500">No tool calls yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-slate-500">
                      <tr>
                        <th className="pb-2 font-medium">Tool</th>
                        <th className="pb-2 text-right font-medium">Calls</th>
                        <th className="pb-2 text-right font-medium">Worked</th>
                        <th className="pb-2 text-right font-medium">Avg time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {o.tools.map((t) => (
                        <tr key={t.tool} className="border-t border-line">
                          <td className="py-2 pr-2">{t.tool}</td>
                          <td className="py-2 text-right tabular-nums">{formatNumber(t.calls)}</td>
                          <td className={`py-2 text-right tabular-nums ${t.reliability < 0.9 ? 'text-amber-300' : ''}`}>
                            {pct(t.reliability, 1)}
                            {t.blocked > 0 && <span className="ml-1 text-xs text-slate-500">({t.blocked} blocked)</span>}
                          </td>
                          <td className="py-2 text-right tabular-nums text-slate-400">{ms(t.avg_ms)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card>
              <h2 className="mb-3 text-sm font-semibold">Why runs failed</h2>
              {o.failure_reasons.length === 0 ? (
                <p className="text-sm text-slate-500">No failed runs in this period.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {o.failure_reasons.map((f) => (
                    <li key={f.reason} className="flex items-start justify-between gap-3">
                      <span className="text-slate-300">{f.reason}</span>
                      <span className="shrink-0 tabular-nums text-slate-400">{f.count}×</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card>
            <h2 className="mb-1 text-sm font-semibold">Needs attention</h2>
            <p className="mb-3 text-xs text-slate-500">Recent answers people marked as bad. Open the trace on the Observability page to see what the assistant did.</p>
            {o.needs_attention.length === 0 ? (
              <p className="text-sm text-slate-500">No bad ratings in this period.</p>
            ) : (
              <ul className="divide-y divide-line">
                {o.needs_attention.map((n) => (
                  <li key={n.feedback_id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="text-slate-200">{n.reason ?? <span className="text-slate-500">No reason given</span>}</p>
                      <p className="text-xs text-slate-500">
                        {n.user_name ?? 'Someone'} · {formatDate(n.created_at)}
                      </p>
                    </div>
                    {n.trace_id && (
                      <Link to="/observability" className="shrink-0 text-xs text-electric hover:underline" title="Find this run on the Observability page">
                        Trace <code>{n.trace_id.slice(0, 8)}</code>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  )
}