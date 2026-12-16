import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ContextPanel from './ContextPanel'
import { agentApi } from '../../lib/api'

vi.mock('../../lib/api', async (orig) => ({
  ...(await orig<typeof import('../../lib/api')>()),
  agentApi: { context: vi.fn(), addMemory: vi.fn(), removeMemory: vi.fn() },
}))

const base = {
  profile: [{ label: 'Role', value: 'Owner' }],
  snapshot: [{ label: 'Leads you can see', value: '12' }],
  memories: [{ id: 'm1', text: 'Reply briefly' }],
  focus: { id: 'l1', name: 'Asha Rao', company: null, city: 'Delhi', status: 'new', priority: 'high', last_contacted: 'never' },
  earlier_messages_summarised: true,
  max_memories: 20,
}

function show(onDetach = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ContextPanel open onClose={() => {}} conversationId="c1" leadId="l1" onDetachLead={onDetach} />
    </QueryClientProvider>,
  )
  return onDetach
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(agentApi.context).mockResolvedValue(base as never)
})

describe('ContextPanel', () => {
  it('shows what the assistant is given', async () => {
    show()
    expect(await screen.findByText('Leads you can see')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.getByText(/Older ones are kept as a short summary/)).toBeInTheDocument()
    expect(screen.getByText('Reply briefly')).toBeInTheDocument()
    expect(agentApi.context).toHaveBeenCalledWith('c1', 'l1')
  })

  it('adds and forgets memories, and can detach the lead', async () => {
    vi.mocked(agentApi.addMemory).mockResolvedValue({ id: 'm2', text: 'Focus city Pune' })
    vi.mocked(agentApi.removeMemory).mockResolvedValue(undefined as never)
    const detach = show()
    await userEvent.type(await screen.findByLabelText('Add something for the assistant to remember'), 'Focus city Pune')
    await userEvent.click(screen.getByRole('button', { name: /Add/ }))
    await waitFor(() => expect(agentApi.addMemory).toHaveBeenCalledWith('Focus city Pune'))
    await userEvent.click(screen.getByRole('button', { name: 'Forget: Reply briefly' }))
    await waitFor(() => expect(agentApi.removeMemory).toHaveBeenCalledWith('m1'))
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(detach).toHaveBeenCalled()
  })

  it('shows a readable error when saving fails', async () => {
    vi.mocked(agentApi.addMemory).mockRejectedValue(Object.assign(new Error('You can keep up to 20 memories. Remove one first.'), { status: 422 }))
    show()
    await userEvent.type(await screen.findByLabelText('Add something for the assistant to remember'), 'one more')
    await userEvent.click(screen.getByRole('button', { name: /Add/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('up to 20 memories')
  })
})