import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({ commits: [] as unknown[], previews: [] as unknown[] }))
const preview = {
  filename: 'leads.csv',
  headers: ['Full Name', 'E-mail'],
  mapping: { name: 'Full Name', email: 'E-mail' },
  total_rows: 3,
  ok: 1,
  errors: 1,
  duplicates: 1,
  rows: [{ row: 2, status: 'ok', message: '', values: { name: 'Priya', email: 'p@x.com' } }],
  problems: [
    { row: 3, status: 'error', message: 'Name is required', values: {} },
    { row: 4, status: 'duplicate', message: 'Matches an existing lead', values: {} },
  ],
  can_import: true,
  note: '',
}
vi.mock('../../lib/api', () => ({
  errorMessage: (_e: unknown, f: string) => f,
  importApi: {
    preview: async (_f: File, m: unknown) => {
      st.previews.push(m)
      return preview
    },
    commit: async (_f: File, m: unknown, d: string) => {
      st.commits.push([m, d])
      return { created: d === 'import' ? 2 : 1, skipped_duplicates: 0, failed: 1, problems: [] }
    },
    template: async () => new Blob(['x']),
  },
}))
vi.mock('../ui/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))

import ImportLeads from './ImportLeads'

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImportLeads open onClose={() => {}} />
    </QueryClientProvider>,
  )
const file = () => new File(['Full Name\nPriya'], 'leads.csv', { type: 'text/csv' })

beforeEach(() => {
  st.commits = []
  st.previews = []
})

describe('ImportLeads', () => {
  it('previews a file, shows counts and problems, and imports', async () => {
    setup()
    await userEvent.upload(screen.getByLabelText(/choose a csv/i), file())
    expect(await screen.findByText('Row 3: Name is required')).toBeInTheDocument()
    expect(screen.getByText('Row 4: Matches an existing lead')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 lead' }))
    expect(await screen.findByText('1 lead imported')).toBeInTheDocument()
    expect(st.commits[0]).toEqual([preview.mapping, 'skip'])
  })

  it('can import duplicates anyway', async () => {
    setup()
    await userEvent.upload(screen.getByLabelText(/choose a csv/i), file())
    await userEvent.click(await screen.findByLabelText('Import duplicates anyway'))
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 leads' }))
    await waitFor(() => expect(st.commits[0]).toEqual([preview.mapping, 'import']))
  })

  it('re-checks when a column is changed', async () => {
    setup()
    await userEvent.upload(screen.getByLabelText(/choose a csv/i), file())
    await screen.findByText('Row 3: Name is required')
    await userEvent.selectOptions(screen.getAllByRole('combobox')[1], 'Full Name')
    await waitFor(() => expect(st.previews).toHaveLength(2))
    expect(st.previews[1]).toMatchObject({ email: 'Full Name' })
  })
})