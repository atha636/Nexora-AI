import { afterEach, describe, expect, it, vi } from 'vitest'
import { UNAUTHORIZED_EVENT, agentApi, handleUnauthorized } from './api'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('expired sessions', () => {
  it('announces an expired login for normal calls but not for login or signup', () => {
    const seen = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, seen)
    handleUnauthorized('/auth/login')
    handleUnauthorized('/auth/signup')
    expect(seen).not.toHaveBeenCalled()
    handleUnauthorized('/leads')
    expect(seen).toHaveBeenCalledTimes(1)
    window.removeEventListener(UNAUTHORIZED_EVENT, seen)
  })

  it('the streaming chat treats a 401 like every other call', async () => {
    const seen = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, seen)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: 'Not authenticated' }), { status: 401 })))
    await expect(agentApi.chatStream('hi', null, () => {})).rejects.toMatchObject({ status: 401 })
    expect(seen).toHaveBeenCalledTimes(1)
    window.removeEventListener(UNAUTHORIZED_EVENT, seen)
    vi.unstubAllGlobals()
  })
})