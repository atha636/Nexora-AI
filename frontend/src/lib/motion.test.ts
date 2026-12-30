import { afterEach, describe, expect, it, vi } from 'vitest'
import { celebrate } from './celebrate'
import { motionEnabled, setMotion } from './motion'

afterEach(() => {
  setMotion(true)
  vi.unstubAllGlobals()
  delete (Element.prototype as { animate?: unknown }).animate
})

describe('the motion switch', () => {
  it('is remembered and marks the page', () => {
    setMotion(false)
    expect(motionEnabled()).toBe(false)
    expect(document.documentElement.dataset.motion).toBe('off')
    expect(localStorage.getItem('nexora-motion')).toBe('off')
    setMotion(true)
    expect(document.documentElement.dataset.motion).toBeUndefined()
  })

  it('always respects the device asking for reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    expect(motionEnabled()).toBe(false)
  })

  it('throws confetti only while motion is on', () => {
    Element.prototype.animate = vi.fn()
    setMotion(false)
    celebrate()
    expect(Element.prototype.animate).not.toHaveBeenCalled()
    setMotion(true)
    celebrate()
    expect(Element.prototype.animate).toHaveBeenCalledTimes(60)
  })
})
