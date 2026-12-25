import { describe, expect, it } from 'vitest'
import { sessionKey } from './session'

const token = (payload: object) => `x.${btoa(JSON.stringify(payload)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.y`

describe('sessionKey', () => {
  it('changes with the person or the company, not with a fresh sign-in to the same one', () => {
    const a = sessionKey(token({ sub: 'u1', org: 'o1', exp: 1 }))
    expect(sessionKey(token({ sub: 'u1', org: 'o1', exp: 999 }))).toBe(a)
    expect(sessionKey(token({ sub: 'u1', org: 'o2' }))).not.toBe(a)
    expect(sessionKey(token({ sub: 'u2', org: 'o1' }))).not.toBe(a)
  })
  it('copes with empty and unreadable tokens', () => {
    expect(sessionKey(null)).toBe('')
    expect(sessionKey('garbage')).toBe('garbage')
  })
})