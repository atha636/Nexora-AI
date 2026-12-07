import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const st = vi.hoisted(() => ({
  enabled: false,
  left: 10,
  calls: [] as string[],
  setupFails: '',
  enableFails: '',
  loginMfa: true,
  codeFails: '',
  exported: [] as Record<string, unknown>[],
}))
vi.mock('qrcode', () => ({ toDataURL: async () => 'data:image/png;base64,AAAA' }))
vi.mock('../../lib/api', () => ({
  errorMessage: (e: unknown, f: string) => (e as Error)?.message || f,
  tokenStore: { get: () => null, set: () => {}, clear: () => {} },
  twoFactorApi: {
    status: async () => ({ enabled: st.enabled, backup_codes_left: st.left }),
    setup: async (pw: string) => {
      if (st.setupFails) throw new Error(st.setupFails)
      st.calls.push(`setup:${pw}`)
      return { secret: 'JBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP' }
    },
    enable: async (code: string) => {
      if (st.enableFails) throw new Error(st.enableFails)
      st.calls.push(`enable:${code}`)
      st.enabled = true
      return ['aaaaa-bbbbb', 'ccccc-ddddd']
    },
    disable: async (pw: string, code: string) => { st.calls.push(`disable:${pw}:${code}`); st.enabled = false },
    newBackupCodes: async () => ['nnnnn-ppppp'],
  },
  auditApi: {
    exportCsv: async (p: Record<string, unknown>) => { st.exported.push(p); return { blob: new Blob(['x']), name: 'a.csv', truncated: false } },
  },
}))
vi.mock('../../lib/download', () => ({ saveBlob: (_b: Blob, n: string) => st.calls.push(`save:${n}`) }))

import TwoFactorPanel from './TwoFactor'
import AuditExport from './AuditExport'
import { ToastProvider } from '../ui/Toast'

const wrap = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><MemoryRouter>{ui}</MemoryRouter></ToastProvider>
  </QueryClientProvider>
)
beforeEach(() => Object.assign(st, { enabled: false, left: 10, calls: [], setupFails: '', enableFails: '', exported: [] }))

describe('two-factor settings', () => {
  it('says it is off and offers to turn it on', async () => {
    render(wrap(<TwoFactorPanel />))
    expect(await screen.findByText('Two-factor login is off')).toBeInTheDocument()
  })

  it('walks through password, key and code, then forces you to confirm saving backup codes', async () => {
    const user = userEvent.setup()
    render(wrap(<TwoFactorPanel />))
    await user.click(await screen.findByRole('button', { name: 'Turn on' }))
    await user.type(screen.getByLabelText('Your password'), 'pw12345678')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByTestId('totp-secret')).toHaveTextContent('JBSWY3DPEHPK3PXP')
    expect(await screen.findByAltText(/QR code/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('6-digit code'), '123456')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText('aaaaa-bbbbb')).toBeInTheDocument()
    const done = screen.getByRole('button', { name: 'Done' })
    expect(done).toBeDisabled()
    await user.click(screen.getByLabelText('I have saved my backup codes'))
    expect(done).toBeEnabled()
    expect(st.calls).toEqual(['setup:pw12345678', 'enable:123456'])
  })

  it('shows a wrong password and stays on the first step', async () => {
    st.setupFails = 'Your password isn’t right.'
    const user = userEvent.setup()
    render(wrap(<TwoFactorPanel />))
    await user.click(await screen.findByRole('button', { name: 'Turn on' }))
    await user.type(screen.getByLabelText('Your password'), 'nope')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('password')
    expect(screen.queryByTestId('totp-secret')).toBeNull()
  })

  it('shows a wrong first code without enabling', async () => {
    st.enableFails = 'That code isn’t right.'
    const user = userEvent.setup()
    render(wrap(<TwoFactorPanel />))
    await user.click(await screen.findByRole('button', { name: 'Turn on' }))
    await user.type(screen.getByLabelText('Your password'), 'pw12345678')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.type(await screen.findByLabelText('6-digit code'), '000000')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('code')
    expect(screen.queryByText('aaaaa-bbbbb')).toBeNull()
  })

  it('warns when backup codes run low and turns off with password and code', async () => {
    st.enabled = true
    st.left = 1
    const user = userEvent.setup()
    render(wrap(<TwoFactorPanel />))
    expect(await screen.findByText(/1 backup code left/)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/running low/)
    await user.click(screen.getByRole('button', { name: 'Turn off' }))
    await user.type(screen.getByLabelText('Your password'), 'pw12345678')
    await user.type(screen.getByLabelText('Authenticator or backup code'), '123456')
    await user.click(screen.getAllByRole('button', { name: 'Turn off' }).at(-1)!)
    await waitFor(() => expect(st.calls).toContain('disable:pw12345678:123456'))
  })
})

describe('audit export', () => {
  it('downloads with the chosen range and area, and blocks a backwards range', async () => {
    const user = userEvent.setup()
    render(wrap(<AuditExport />))
    await user.selectOptions(screen.getByLabelText('What'), 'auth')
    await user.click(screen.getByRole('button', { name: /Download CSV/ }))
    await waitFor(() => expect(st.exported).toHaveLength(1))
    expect(st.exported[0]).toMatchObject({ action: 'auth' })
    expect(st.calls).toContain('save:a.csv')
    const from = screen.getByLabelText('From')
    await user.clear(from)
    await user.type(from, '2999-01-01')
    expect(screen.getByRole('alert')).toHaveTextContent(/must not be after/)
    expect(screen.getByRole('button', { name: /Download CSV/ })).toBeDisabled()
  })
})