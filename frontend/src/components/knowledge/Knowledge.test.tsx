import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  role: 'manager',
  docs: [] as Record<string, unknown>[],
  fromUrl: [] as string[],
  asked: [] as [string, string | undefined][],
  failUrl: '' as string,
  answers: 0,
}))
const doc = (o: Record<string, unknown> = {}) => ({
  id: 'd1', filename: 'refunds.txt', file_type: 'txt', file_size: 2048, status: 'ready', error_message: null, page_count: null, chunk_count: 3,
  ocr_pages: 0, source_url: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', ...o,
})
const answer = (n: number) => ({
  answer: `Answer number ${n} [1]`, found: true, reason: null, sources_considered: 1, model: 'm', latency_ms: 100, prompt_tokens: 10, completion_tokens: 5,
  citations: [{ number: 1, chunk_id: `c${n}`, document_id: 'd1', filename: 'refunds.txt', page_number: null, chunk_index: 0, snippet: 'thirty days', score: 0.9 }],
})
vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown, f: string) => (e as Error)?.message || f,
  documentsApi: {
    list: async () => st.docs,
    upload: async () => doc(),
    remove: async () => undefined,
    reindex: async () => doc(),
    search: async () => ({ query: '', hits: [] }),
    fromUrl: async (url: string) => {
      st.fromUrl.push(url)
      if (st.failUrl) throw new Error(st.failUrl)
      return doc()
    },
    ask: async (q: string, id?: string) => {
      st.asked.push([q, id])
      return answer(++st.answers)
    },
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ can: (r: string) => canFor(st.role)(r) }) }))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import Knowledge from '../../pages/Knowledge'
import AskPanel from './AskPanel'
import { canFor } from '../../test/permissions'

const wrap = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  )

beforeEach(() => {
  st.role = 'manager'
  st.docs = [doc()]
  st.fromUrl = []
  st.asked = []
  st.failUrl = ''
  st.answers = 0
  Element.prototype.scrollIntoView = vi.fn()
})

describe('Add from a web address', () => {
  it('sends a tidied address', async () => {
    const user = userEvent.setup()
    wrap(<Knowledge />)
    await user.type(await screen.findByLabelText(/Add from a web address/), 'example.com/refunds')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(st.fromUrl).toEqual(['https://example.com/refunds']))
  })

  it('checks the address before calling the server', async () => {
    const user = userEvent.setup()
    wrap(<Knowledge />)
    await user.type(await screen.findByLabelText(/Add from a web address/), 'javascript:alert(1)')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/full web address/)
    expect(st.fromUrl).toEqual([])
  })

  it('shows the server reason when it refuses', async () => {
    const user = userEvent.setup()
    st.failUrl = 'Only public web pages can be added.'
    wrap(<Knowledge />)
    await user.type(await screen.findByLabelText(/Add from a web address/), 'https://10.0.0.5/admin')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only public web pages can be added.')
  })

  it('is only offered to managers', async () => {
    st.role = 'employee'
    wrap(<Knowledge />)
    await screen.findByText('refunds.txt')
    expect(screen.queryByLabelText(/Add from a web address/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete refunds/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Chat with refunds/ })).toBeEnabled() // everyone can chat
  })
})

describe('Document rows', () => {
  it('flags scanned documents and links to the source site', async () => {
    st.docs = [doc({ ocr_pages: 2, page_count: 2, source_url: 'https://www.example.com/handbook.pdf' })]
    wrap(<Knowledge />)
    expect(await screen.findByText(/Scanned · 2 pages read/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'From example.com' })
    expect(link).toHaveAttribute('href', 'https://www.example.com/handbook.pdf')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('never links to a stored address that is not http(s)', async () => {
    st.docs = [doc({ source_url: 'javascript:alert(1)' })]
    wrap(<Knowledge />)
    await screen.findByText('refunds.txt')
    expect(screen.queryByRole('link', { name: /From/ })).toBeNull()
  })

  it('cannot chat with a document that is not ready', async () => {
    st.docs = [doc({ status: 'processing' })]
    wrap(<Knowledge />)
    expect(await screen.findByRole('button', { name: /Chat with refunds/ })).toBeDisabled()
  })
})

describe('Chat with one document', () => {
  it('scopes the questions to that document', async () => {
    const user = userEvent.setup()
    st.docs = [doc(), doc({ id: 'd2', filename: 'shipping.txt' })]
    wrap(<Knowledge />)
    await user.click(await screen.findByRole('button', { name: 'Chat with shipping.txt' }))
    expect(await screen.findByText('Chat with this document')).toBeInTheDocument()
    expect(screen.getByText('shipping.txt', { selector: 'strong' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Ask a question'), 'How long does delivery take?')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    await waitFor(() => expect(st.asked).toEqual([['How long does delivery take?', 'd2']]))
  })

  it('goes back to all documents', async () => {
    const user = userEvent.setup()
    wrap(<Knowledge />)
    await user.click(await screen.findByRole('button', { name: /Chat with refunds/ }))
    await user.click(screen.getByRole('button', { name: 'Ask all documents instead' }))
    expect(screen.getByText('Ask your documents')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Ask a question'), 'What is the policy?')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    await waitFor(() => expect(st.asked).toEqual([['What is the policy?', undefined]]))
  })

  it('clears the scope when its document is chosen away or removed from view', async () => {
    const user = userEvent.setup()
    st.docs = [doc(), doc({ id: 'd2', filename: 'shipping.txt' })]
    wrap(<Knowledge />)
    await user.click(await screen.findByRole('button', { name: 'Chat with refunds.txt' }))
    await user.type(screen.getByLabelText('Ask a question'), 'First question here')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByText('First question here')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Chat with shipping.txt' }))
    await waitFor(() => expect(screen.queryByText('First question here')).toBeNull()) // a new document starts a fresh chat
  })
})

describe('AskPanel history', () => {
  it('keeps recent answers, newest first, capped at five', async () => {
    const user = userEvent.setup()
    wrap(<AskPanel disabled={false} />)
    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText('Ask a question'), `Question number ${i}`)
      await user.click(screen.getByRole('button', { name: 'Ask' }))
      await screen.findByText(`Question number ${i}`)
    }
    expect(screen.queryByText('Question number 1')).toBeNull()
    const questions = screen.getAllByText(/^Question number \d$/).map((e) => e.textContent)
    expect(questions).toEqual(['Question number 6', 'Question number 5', 'Question number 4', 'Question number 3', 'Question number 2'])
  })

  it('gives every answer its own source anchors', async () => {
    const user = userEvent.setup()
    wrap(<AskPanel disabled={false} />)
    for (const q of ['First question', 'Second question']) {
      await user.type(screen.getByLabelText('Ask a question'), q)
      await user.click(screen.getByRole('button', { name: 'Ask' }))
      await screen.findByText(q)
    }
    const links = screen.getAllByRole('link', { name: 'Source 1' }).map((a) => a.getAttribute('href'))
    expect(new Set(links).size).toBe(2)
    for (const href of links) expect(document.getElementById(href!.slice(1))).not.toBeNull()
  })

  it('shows document-specific suggestions when scoped', () => {
    wrap(<AskPanel disabled={false} scope={doc() as never} />)
    expect(screen.getByRole('button', { name: /Summarize the key points/ })).toBeInTheDocument()
    expect(within(document.body).queryByRole('button', { name: /refund policy\?/ })).toBeNull()
  })
})