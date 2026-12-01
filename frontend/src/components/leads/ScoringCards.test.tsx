import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ hot: [] as unknown[], score: {} as Record<string, unknown>, fail: false, forecast: {} as Record<string, unknown> }))
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f: string) => f,
  scoringApi: {
    hotLeads: async () => {
      if (st.fail) throw new Error('x')
      return st.hot
    },
    lead: async () => st.score,
  },
  analyticsApi: { forecast: async () => st.forecast },
}))

import ForecastCard from '../analytics/ForecastCard'
import HotLeadsCard from '../dashboard/HotLeadsCard'
import LeadScoreCard from './LeadScoreCard'

const wrap = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  )

beforeEach(() => {
  st.hot = []
  st.fail = false
})

describe('HotLeadsCard', () => {
  it('shows an empty state', async () => {
    wrap(<HotLeadsCard />)
    expect(await screen.findByText(/No open leads yet/)).toBeInTheDocument()
  })
  it('lists leads best first with links and scores', async () => {
    st.hot = [
      { lead_id: 'a', name: 'Priya', company: 'Acme', city: 'Delhi', status: 'new', priority: 'high', score: 90, band: 'hot', reasons: [{ label: 'High priority', points: 25 }] },
      { lead_id: 'b', name: 'Rahul', company: null, city: null, status: 'contacted', priority: 'low', score: 30, band: 'cold', reasons: [] },
    ]
    wrap(<HotLeadsCard />)
    expect(await screen.findByRole('link', { name: 'Priya' })).toHaveAttribute('href', '/leads/a')
    expect(screen.getByText('Hot 90')).toBeInTheDocument()
    expect(screen.getByText('Cold 30')).toBeInTheDocument()
    expect(screen.getByText('Acme · Delhi')).toBeInTheDocument()
  })
  it('shows an error with retry', async () => {
    st.fail = true
    wrap(<HotLeadsCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load leads.')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

describe('LeadScoreCard', () => {
  it('explains every point', async () => {
    st.score = { lead_id: 'a', score: 62, band: 'warm', reasons: [{ label: 'Starting score', points: 20 }, { label: 'Not contacted for 30 days', points: -10 }] }
    wrap(<LeadScoreCard leadId="a" />)
    expect(await screen.findByText('Warm 62')).toBeInTheDocument()
    expect(screen.getByText('+20')).toHaveClass('text-emerald-400')
    expect(screen.getByText('-10')).toHaveClass('text-red-400')
    expect(screen.getByRole('meter', { name: 'Lead score' })).toHaveAttribute('aria-valuenow', '62')
  })
  it('says closed leads are not scored', async () => {
    st.score = { lead_id: 'a', score: 0, band: 'closed', reasons: [] }
    wrap(<LeadScoreCard leadId="a" />)
    expect(await screen.findByText(/Not scored/)).toBeInTheDocument()
    expect(screen.queryByRole('meter')).toBeNull()
  })
})

describe('ForecastCard', () => {
  const pipeline = { open_leads: 12, win_rate_pct: 20, win_rate_basis: 'a 20% default, because there are fewer than 10 closed leads', avg_deal: 1750, expected_deals: 3.4, expected_revenue: 5950 }
  it('explains when there is too little history', async () => {
    st.forecast = { points: [], enough_data: false, confidence: 'low', trend_pct: null, next_month: null, method: '', note: 'Only 1 full month of sales so far. A forecast needs at least 3.', pipeline }
    wrap(<ForecastCard />)
    expect(await screen.findByText(/Only 1 full month/)).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument() // the pipeline estimate still shows
  })
  it('shows the expectation, confidence and the honest basis of the pipeline estimate', async () => {
    st.forecast = {
      points: [{ month: '2026-10', revenue: 100, forecast: null, low: null, high: null, partial: false }, { month: '2026-11', revenue: 20, forecast: 120, low: 90, high: 150, partial: true }],
      enough_data: true, confidence: 'medium', trend_pct: 4.5, next_month: 120, method: 'Straight-line trend.', note: 'A planning aid.', pipeline,
    }
    wrap(<ForecastCard />)
    expect(await screen.findByText(/Medium confidence/)).toBeInTheDocument()
    expect(screen.getByText(/trend \+4.5% of an average month/)).toBeInTheDocument()
    expect(screen.getByText(/a 20% default/)).toBeInTheDocument()
    expect(screen.getByText(/An estimate, not a promise/)).toBeInTheDocument()
  })
})