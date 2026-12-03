import { useCallback, useEffect, useRef, useState } from 'react'
import { appendSpoken, getRecognitionCtor, voiceErrorKey, type VoiceErrorKey, type VoiceLang } from '../lib/speech'

/**
 * Dictation into a text field. `getText` is read once when listening starts; spoken words are appended to that text.
 * The field is best left alone while the microphone is on, because the next result rewrites it from that starting text.
 */
export function useSpeechInput(opts: { lang: VoiceLang; getText: () => string; setText: (v: string) => void }) {
  const Ctor = getRecognitionCtor()
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState<VoiceErrorKey>(null)
  const rec = useRef<ReturnType<typeof makeRec> | null>(null)
  const optsRef = useRef(opts)
  optsRef.current = opts
  const base = useRef('')

  function makeRec() {
    return Ctor ? new Ctor() : null
  }

  const stop = useCallback(() => rec.current?.stop(), [])

  const start = useCallback(() => {
    const r = makeRec()
    if (!r) return
    setError(null)
    setInterim('')
    base.current = optsRef.current.getText()
    r.lang = optsRef.current.lang
    r.continuous = true
    r.interimResults = true
    r.onresult = (e) => {
      let finals = ''
      let partial = ''
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i]
        const text = res[0]?.transcript ?? ''
        if (res.isFinal) finals += ' ' + text
        else partial += ' ' + text
      }
      // Re-derive from the start each time: results are cumulative within one session.
      optsRef.current.setText(appendSpoken(base.current, finals))
      setInterim(partial.trim())
    }
    r.onerror = (e) => setError(voiceErrorKey(e.error))
    r.onend = () => {
      setListening(false)
      setInterim('')
      rec.current = null
    }
    rec.current = r
    try {
      r.start()
      setListening(true)
    } catch {
      setError('voice.failed')
      rec.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Ctor])

  // Stop the microphone when the component goes away.
  useEffect(() => () => rec.current?.abort(), [])

  return { supported: !!Ctor, listening, interim, error, start, stop, clearError: () => setError(null) }
}