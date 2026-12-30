import { useQuery } from '@tanstack/react-query'
import { CopyCheck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import DuplicateGroupCard from '../components/dataquality/DuplicateGroupCard'
import MergeDialog from '../components/dataquality/MergeDialog'
import { Card, Skeleton } from '../components/ui/Card'
import { dataQualityApi, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'

type Tab = 'duplicates' | 'issues'

export default function DataQuality() {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>('duplicates')
  const [kind, setKind] = useState('no_contact')
  const [merging, setMerging] = useState<{ keep: string; merge: string[] } | null>(null)
  const summary = useQuery({ queryKey: ['data-quality', 'summary'], queryFn: dataQualityApi.summary })
  const dups = useQuery({ queryKey: ['data-quality', 'duplicates'], queryFn: dataQualityApi.duplicates, enabled: tab === 'duplicates' })
  const issues = useQuery({ queryKey: ['data-quality', 'issues', kind], queryFn: () => dataQualityApi.issues(kind), enabled: tab === 'issues' })
  const s = summary.data

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <CopyCheck className="h-6 w-6 text-brand" aria-hidden /> Data quality
        </h1>
        <p className="mt-1 text-sm text-slate-400">Find duplicate leads and incomplete records, and clean them up. Checks use fixed rules, so results are repeatable and nothing leaves your account.</p>
      </div>

      {summary.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : summary.isError || !s ? (
        <p role="alert" className="text-sm text-red-400">
          {errorMessage(summary.error, 'Could not load the report.')}
        </p>
      ) : (
        <Card className="p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Complete records</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight">{s.score_pct}%</p>
              <p className="mt-0.5 text-xs text-slate-400">
                {s.clean_leads} of {s.total_leads} leads have no problems
              </p>
            </div>
            <div className="text-right text-sm text-slate-300">
              <p>
                {s.duplicate_groups} duplicate group{s.duplicate_groups === 1 ? '' : 's'}
              </p>
              <p className="text-xs text-slate-400">{s.duplicate_leads} leads involved</p>
            </div>
          </div>
          <div
            className="mt-4 h-2 overflow-hidden rounded-full bg-navy-700"
            role="progressbar"
            aria-label="Complete records"
            aria-valuenow={s.score_pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="nx-grow h-full rounded-full bg-brand" style={{ width: `${s.score_pct}%` }} />
          </div>
          {s.scanned_limit_hit && <p className="mt-3 text-xs text-amber-300">Only the first 5,000 leads were checked.</p>}
        </Card>
      )}

      <div role="tablist" aria-label="Data quality views" className="flex gap-2 border-b border-line">
        {(['duplicates', 'issues'] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t ? 'border-brand text-white' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
          >
            {t === 'duplicates' ? `Duplicates${s ? ` (${s.duplicate_groups})` : ''}` : 'Missing or wrong details'}
          </button>
        ))}
      </div>

      {tab === 'duplicates' ? (
        dups.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : dups.isError ? (
          <p role="alert" className="text-sm text-red-400">
            {errorMessage(dups.error, 'Could not load duplicates.')}
          </p>
        ) : (dups.data?.items ?? []).length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-400">No duplicates found. Matching looks at email, phone, and the same name with the same company or city.</Card>
        ) : (
          <div className="space-y-3">
            {!can('leads.delete') && <p className="text-xs text-slate-500">You can review duplicates here. Merging needs permission to delete leads, so ask a manager.</p>}
            {dups.data!.items.map((g) => (
              <DuplicateGroupCard key={g.id} group={g} canMerge={can('leads.delete')} onReview={(keep, merge) => setMerging({ keep, merge })} />
            ))}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {s &&
              Object.entries(s.issue_labels).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setKind(k)}
                  aria-pressed={kind === k}
                  className={`rounded-full border px-3 py-1 text-xs ${kind === k ? 'border-brand bg-brand/15 text-white' : 'border-line text-slate-300 hover:bg-navy-700'}`}
                >
                  {label} ({s.issue_counts[k] ?? 0})
                </button>
              ))}
          </div>
          {issues.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : issues.isError ? (
            <p role="alert" className="text-sm text-red-400">
              {errorMessage(issues.error, 'Could not load this list.')}
            </p>
          ) : (issues.data?.items ?? []).length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-400">None of your leads have this problem.</Card>
          ) : (
            <Card className="divide-y divide-line">
              {issues.data!.items.map((l) => (
                <Link key={l.id} to={`/leads/${l.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-navy-700/50">
                  <span className="font-medium text-slate-100">{l.name}</span>
                  <span className="truncate text-xs text-slate-400">{[l.email, l.phone].filter(Boolean).join(' · ') || 'No contact details'}</span>
                </Link>
              ))}
              {issues.data!.total > issues.data!.items.length && (
                <p className="px-4 py-2 text-xs text-slate-500">Showing the first {issues.data!.items.length} of {issues.data!.total}.</p>
              )}
            </Card>
          )}
        </div>
      )}

      {merging && <MergeDialog keepId={merging.keep} mergeIds={merging.merge} onClose={() => setMerging(null)} />}
    </div>
  )
}
