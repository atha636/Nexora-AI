/** Helpers for browser speech-to-text. Kept free of React so they are easy to test. */

export type VoiceLang = 'en-IN' | 'hi-IN'
export const VOICE_LANGS: { code: VoiceLang; short: string; label: string }[] = [
  { code: 'en-IN', short: 'EN', label: 'English (India)' },
  { code: 'hi-IN', short: 'हि', label: 'हिन्दी' },
]
const KEY = 'nexora-voice-lang'

/** Voice language follows the app language until the user picks one explicitly. */
export function voiceLangFor(appLang: string): VoiceLang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en-IN' || saved === 'hi-IN') return saved
  } catch {
    /* storage can be blocked */
  }
  return appLang === 'hi' ? 'hi-IN' : 'en-IN'
}
export function saveVoiceLang(l: VoiceLang) {
  try {
    localStorage.setItem(KEY, l)
  } catch {
    /* ignore */
  }
}

// Minimal shape of the (still prefixed in Chrome/Safari) Web Speech API.
export interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
export function getRecognitionCtor(w: unknown = typeof window === 'undefined' ? undefined : window): (new () => RecognitionLike) | null {
  const x = w as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike } | undefined
  return x?.SpeechRecognition ?? x?.webkitSpeechRecognition ?? null
}

/** Joins what was already typed with newly spoken text, with exactly one space between them. */
export function appendSpoken(base: string, spoken: string): string {
  const s = spoken.replace(/\s+/g, ' ').trim()
  if (!s) return base
  if (!base.trim()) return s
  return base.replace(/\s+$/, '') + ' ' + s
}

export type VoiceErrorKey = 'voice.denied' | 'voice.noSpeech' | 'voice.network' | 'voice.failed' | null
/** Maps SpeechRecognition error codes to a message key. "aborted" is the user stopping, not an error. */
export function voiceErrorKey(code: string): VoiceErrorKey {
  switch (code) {
    case 'aborted':
      return null
    case 'not-allowed':
    case 'service-not-allowed':
      return 'voice.denied'
    case 'no-speech':
    case 'audio-capture':
      return 'voice.noSpeech'
    case 'network':
      return 'voice.network'
    default:
      return 'voice.failed'
  }
}