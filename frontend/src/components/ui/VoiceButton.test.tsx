import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VoiceButton from './VoiceButton'

type Handler = ((e: unknown) => void) | null
const made: Fake[] = []
class Fake {
  lang = ''
  continuous = false
  interimResults = false
  onresult: Handler = null
  onerror: Handler = null
  onend: (() => void) | null = null
  started = false
  aborted = false
  constructor() {
    made.push(this)
  }
  start() {
    this.started = true
  }
  stop() {
    this.onend?.()
  }
  abort() {
    this.aborted = true
  }
}
const say = (r: Fake, parts: [string, boolean][]) =>
  act(() => r.onresult?.({ resultIndex: 0, results: parts.map(([t, f]) => Object.assign([{ transcript: t }], { isFinal: f })) }))

beforeEach(() => {
  made.length = 0
  localStorage.clear()
  ;(window as unknown as Record<string, unknown>).webkitSpeechRecognition = Fake
})
afterEach(() => {
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition
})

describe('VoiceButton', () => {
  it('appends final speech to the existing text', async () => {
    const user = userEvent.setup()
    const set = vi.fn()
    render(<VoiceButton getText={() => 'Call Asha'} setText={set} />)
    await user.click(screen.getByRole('button', { name: /Speak in English/ }))
    expect(made[0].lang).toBe('en-IN')
    expect(made[0].started).toBe(true)
    say(made[0], [['tomorrow', true], ['at five', false]])
    expect(set).toHaveBeenLastCalledWith('Call Asha tomorrow')
    say(made[0], [['tomorrow', true], ['at five', true]])
    expect(set).toHaveBeenLastCalledWith('Call Asha tomorrow at five')
  })

  it('switches to Hindi and remembers it', async () => {
    const user = userEvent.setup()
    render(<VoiceButton getText={() => ''} setText={() => {}} />)
    await user.click(screen.getByRole('button', { name: /Switch voice language/ }))
    await user.click(screen.getByRole('button', { name: /Speak in/ }))
    expect(made[0].lang).toBe('hi-IN')
    expect(localStorage.getItem('nexora-voice-lang')).toBe('hi-IN')
  })

  it('toggles to stop and shows a friendly error when permission is denied', async () => {
    const user = userEvent.setup()
    render(<VoiceButton getText={() => ''} setText={() => {}} />)
    await user.click(screen.getByRole('button', { name: /Speak in/ }))
    expect(screen.getByRole('button', { name: 'Stop listening' })).toHaveAttribute('aria-pressed', 'true')
    act(() => made[0].onerror?.({ error: 'not-allowed' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/Microphone access is blocked/)
    await user.click(screen.getByRole('button', { name: 'Stop listening' }))
    expect(screen.getByRole('button', { name: /Speak in/ })).toHaveAttribute('aria-pressed', 'false')
  })

  it('turns the microphone off when removed', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<VoiceButton getText={() => ''} setText={() => {}} />)
    await user.click(screen.getByRole('button', { name: /Speak in/ }))
    unmount()
    expect(made[0].aborted).toBe(true)
  })

  it('explains when the browser has no speech support', () => {
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    render(<VoiceButton getText={() => ''} setText={() => {}} />)
    expect(screen.getByRole('img', { name: /not supported/ })).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})