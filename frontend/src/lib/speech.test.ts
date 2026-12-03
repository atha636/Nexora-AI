import { beforeEach, describe, expect, it } from 'vitest'
import { appendSpoken, getRecognitionCtor, saveVoiceLang, voiceErrorKey, voiceLangFor } from './speech'

describe('speech helpers', () => {
  beforeEach(() => localStorage.clear())

  it('appends spoken text with a single space', () => {
    expect(appendSpoken('', '  hello   world ')).toBe('hello world')
    expect(appendSpoken('Call Asha', 'tomorrow')).toBe('Call Asha tomorrow')
    expect(appendSpoken('Call Asha   ', 'tomorrow')).toBe('Call Asha tomorrow')
    expect(appendSpoken('keep me', '   ')).toBe('keep me')
  })

  it('keeps Hindi text intact', () => {
    expect(appendSpoken('नोट:', 'कल फोन करना है')).toBe('नोट: कल फोन करना है')
  })

  it('follows the app language until a choice is saved', () => {
    expect(voiceLangFor('en')).toBe('en-IN')
    expect(voiceLangFor('hi')).toBe('hi-IN')
    saveVoiceLang('en-IN')
    expect(voiceLangFor('hi')).toBe('en-IN')
  })

  it('ignores a corrupted saved value', () => {
    localStorage.setItem('nexora-voice-lang', 'fr-FR')
    expect(voiceLangFor('hi')).toBe('hi-IN')
  })

  it('finds the prefixed constructor', () => {
    class R {}
    expect(getRecognitionCtor({ webkitSpeechRecognition: R })).toBe(R)
    expect(getRecognitionCtor({ SpeechRecognition: R })).toBe(R)
    expect(getRecognitionCtor({})).toBeNull()
  })

  it('maps error codes', () => {
    expect(voiceErrorKey('aborted')).toBeNull()
    expect(voiceErrorKey('not-allowed')).toBe('voice.denied')
    expect(voiceErrorKey('no-speech')).toBe('voice.noSpeech')
    expect(voiceErrorKey('network')).toBe('voice.network')
    expect(voiceErrorKey('weird')).toBe('voice.failed')
  })
})