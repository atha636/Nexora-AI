import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Assistant from './Assistant'
import { agentApi } from '../lib/api'

vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: { full_name: 'Olivia Owner' } }) }))
vi.mock('../components/ui/Toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  agentApi: { conversations: vi.fn(), conversation: vi.fn(), remove: vi.fn(), chat: vi.fn(), chatStream: vi.fn(), context: vi.fn() },
}))

const answer = {
  conversation: { id: 'c1', title: 'hi', created_at: '', updated_at: '' },
  user_message: { id: 'u1', role: 'user', content: 'hi', blocks: null, created_at: '' },
  assistant_message: { id: 'a1', role: 'assistant', content: 'Final answer', blocks: null, created_at: '' },
  run_id: 'r', trace_id: 't', usage: { steps: 1, tool_calls: 0, prompt_tokens: 1, completion_tokens: 1, duration_ms: 1 },
}

function renderPage(url = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Assistant />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  vi.clearAllMocks()
  vi.mocked(agentApi.conversations).mockResolvedValue([])
})

describe('Assistant streaming', () => {
  it('shows tools and words as they arrive, then the saved answer', async () => {
    let finish: (v: typeof answer) => void = () => {}
    vi.mocked(agentApi.chatStream).mockImplementation(async (_m, _c, onEvent) => {
      onEvent({ type: 'tool_start', name: 'search_leads' })
      onEvent({ type: 'tool_end', name: 'search_leads', status: 'ok', summary: 'Found 3 leads', error: null, duration_ms: 5 })
      onEvent({ type: 'token', text: 'Streaming words' })
      return new Promise((r) => (finish = r as never))
    })
    vi.mocked(agentApi.conversation).mockResolvedValue({ ...answer.conversation, messages: [answer.user_message, answer.assistant_message] } as never)
    renderPage()
    await userEvent.type(screen.getByLabelText('Message the assistant'), 'hi{Enter}')
    expect(await screen.findByText('Streaming words')).toBeInTheDocument()
    expect(screen.getByText('search leads')).toBeInTheDocument()
    expect(screen.getByText(/Found 3 leads/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    finish(answer)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument())
  })

  it('Stop cancels the request and gives the question back', async () => {
    vi.mocked(agentApi.chatStream).mockImplementation(
      (_m, _c, _e, signal) =>
        new Promise((_res, rej) => signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    )
    renderPage()
    const box = screen.getByLabelText('Message the assistant')
    await userEvent.type(box, 'a long question{Enter}')
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(box).toHaveValue('a long question'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('falls back to the normal request when streaming is unavailable', async () => {
    vi.mocked(agentApi.chatStream).mockRejectedValue(Object.assign(new Error('nope'), { status: 404 }))
    vi.mocked(agentApi.chat).mockResolvedValue(answer as never)
    vi.mocked(agentApi.conversation).mockResolvedValue({ ...answer.conversation, messages: [answer.user_message, answer.assistant_message] } as never)
    renderPage()
    await userEvent.type(screen.getByLabelText('Message the assistant'), 'hi{Enter}')
    expect(await screen.findByText('Final answer')).toBeInTheDocument()
    expect(agentApi.chat).toHaveBeenCalled()
  })

  it('shows a readable error when the stream reports one', async () => {
    vi.mocked(agentApi.chatStream).mockRejectedValue(Object.assign(new Error('The AI service is busy.'), { status: 503 }))
    renderPage()
    await userEvent.type(screen.getByLabelText('Message the assistant'), 'hi{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('The AI service is busy.')
  })

  it('attaches the lead from ?lead= and sends its id with the message', async () => {
    vi.mocked(agentApi.context).mockResolvedValue({ focus: { id: 'l1', name: 'Asha Rao' } } as never)
    vi.mocked(agentApi.chatStream).mockResolvedValue(answer as never)
    vi.mocked(agentApi.conversation).mockResolvedValue({ ...answer.conversation, messages: [answer.user_message, answer.assistant_message] } as never)
    renderPage('/?lead=l1')
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Message the assistant'), 'summarise this lead{Enter}')
    await waitFor(() => expect(agentApi.chatStream).toHaveBeenCalled())
    expect(vi.mocked(agentApi.chatStream).mock.calls[0][4]).toBe('l1')
    await userEvent.click(screen.getByRole('button', { name: 'Remove attached lead' }))
    await waitFor(() => expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument())
  })
})