import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TrustButton from './TrustPanel'
import { agentApi } from '../../lib/api'

vi.mock('../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../lib/api')>()), agentApi: { trust: vi.fn() } }))

const report = {
  level: 'medium',
  checks: [
    { key: 'data', status: 'ok', text: 'Built from 1 data lookup.' },
    { key: 'numbers', status: 'warn', text: 'These figures were not found in the returned data: 87,321.' },
  ],
  tools: [{ name: 'get_sales_summary', status: 'ok', summary: 'Revenue 123,456', error: null, duration_ms: 4, arguments: { months: 3 } }],
  sources: [],
  model: 'llama-test', trace_id: 'abc123', duration_ms: 1500, prompt_tokens: 20, completion_tokens: 10,
}

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrustButton messageId="m1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => vi.clearAllMocks())

describe('TrustButton', () => {
  it('loads nothing until opened, then shows level, checks, data used and run details', async () => {
    vi.mocked(agentApi.trust).mockResolvedValue(report as never)
    show()
    expect(agentApi.trust).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: /How reliable/ }))
    expect(await screen.findByText('Confidence: Check one thing')).toBeInTheDocument()
    expect(screen.getByText(/87,321/)).toBeInTheDocument()
    expect(screen.getByText('get sales summary')).toBeInTheDocument()
    expect(screen.getByText(/months = 3/)).toBeInTheDocument()
    expect(screen.getByText(/Trace abc123/)).toBeInTheDocument()
    expect(screen.getByText(/30 tokens/)).toBeInTheDocument()
  })

  it('shows an error message when the report cannot be loaded', async () => {
    vi.mocked(agentApi.trust).mockRejectedValue(new Error('x'))
    show()
    await userEvent.click(screen.getByRole('button', { name: /How reliable/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load')
  })
})