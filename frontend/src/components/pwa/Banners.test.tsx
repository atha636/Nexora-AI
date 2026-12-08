import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OfflineBanner from './OfflineBanner'
import UpdateBanner from './UpdateBanner'

vi.mock('../../pwa/registerSW', () => ({
  registerServiceWorker: (cb: () => void) => {
    ;(globalThis as Record<string, unknown>).__readyCb = cb
  },
  activateWaitingServiceWorker: vi.fn(),
}))

describe('OfflineBanner', () => {
  const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true })
  afterEach(() => setOnline(true))

  it('is hidden while online and appears when the connection drops', () => {
    setOnline(true)
    render(<OfflineBanner />)
    expect(screen.queryByRole('status')).toBeNull()
    act(() => {
      setOnline(false)
      window.dispatchEvent(new Event('offline'))
    })
    expect(screen.getByRole('status')).toHaveTextContent(/offline/i)
  })
})

describe('UpdateBanner', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      configurable: true,
    })
  })

  it('stays hidden until an update is ready, then offers to reload', async () => {
    render(<UpdateBanner />)
    expect(screen.queryByRole('status')).toBeNull()
    ;(globalThis as { __readyCb?: () => void }).__readyCb?.()
    expect(await screen.findByText(/new version/i)).toBeInTheDocument()
    const user = userEvent.setup()
    const btn = screen.getByRole('button', { name: 'Reload' })
    await user.click(btn)
    expect(btn).toBeDisabled()
  })
})