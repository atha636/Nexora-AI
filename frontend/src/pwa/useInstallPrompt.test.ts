import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useInstallPrompt } from './useInstallPrompt'

function fire(name: string, extra: Record<string, unknown> = {}) {
  const e = new Event(name, { cancelable: true })
  Object.assign(e, extra)
  window.dispatchEvent(e)
  return e
}

afterEach(() => vi.restoreAllMocks())

describe('useInstallPrompt', () => {
  it('starts with nothing to install', () => {
    const { result } = renderHook(() => useInstallPrompt())
    expect(result.current.canInstall).toBe(false)
    expect(result.current.installed).toBe(false)
  })

  it('becomes installable after the browser offers, and installing clears it', async () => {
    const { result } = renderHook(() => useInstallPrompt())
    const userChoice = Promise.resolve({ outcome: 'accepted' as const })
    const prompt = vi.fn()
    act(() => {
      fire('beforeinstallprompt', { prompt, userChoice })
    })
    expect(result.current.canInstall).toBe(true)
    let outcome: string | undefined
    await act(async () => {
      outcome = await result.current.install()
    })
    expect(prompt).toHaveBeenCalled()
    expect(outcome).toBe('accepted')
    expect(result.current.canInstall).toBe(false)
  })

  it('install() is a no-op if the browser never offered', async () => {
    const { result } = renderHook(() => useInstallPrompt())
    const outcome = await act(() => result.current.install())
    expect(outcome).toBe('unavailable')
  })

  it('appinstalled marks it installed even without a captured prompt', () => {
    const { result } = renderHook(() => useInstallPrompt())
    act(() => fire('appinstalled'))
    expect(result.current.installed).toBe(true)
    expect(result.current.canInstall).toBe(false)
  })
})