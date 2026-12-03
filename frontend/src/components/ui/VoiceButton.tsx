import { Mic, Square } from 'lucide-react'
import { useState } from 'react'
import { useSpeechInput } from '../../hooks/useSpeechInput'
import { useT } from '../../i18n'
import { saveVoiceLang, VOICE_LANGS, voiceLangFor, type VoiceLang } from '../../lib/speech'

/** Dictation button with a small language switch (English / Hindi). Speech is appended to the field's text. */
export default function VoiceButton({ getText, setText, disabled = false }: { getText: () => string; setText: (v: string) => void; disabled?: boolean }) {
  const { t, lang: appLang } = useT()
  const [lang, setLang] = useState<VoiceLang>(() => voiceLangFor(appLang))
  const v = useSpeechInput({ lang, getText, setText })
  const next = VOICE_LANGS.find((l) => l.code !== lang)!
  const current = VOICE_LANGS.find((l) => l.code === lang)!

  if (!v.supported) {
    return (
      <span title={t('voice.unsupported')} className="grid size-9 shrink-0 place-items-center text-slate-600">
        <Mic className="size-4 opacity-40" aria-label={t('voice.unsupported')} role="img" />
      </span>
    )
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      {!v.listening && (
        <button
          type="button"
          aria-label={t('voice.switchTo', { lang: next.label })}
          title={t('voice.switchTo', { lang: next.label })}
          disabled={disabled}
          onClick={() => {
            setLang(next.code)
            saveVoiceLang(next.code)
          }}
          className="h-7 rounded-md border border-line px-1.5 text-xs text-slate-300 transition hover:bg-white/10 disabled:opacity-40"
        >
          {current.short}
        </button>
      )}
      <button
        type="button"
        aria-pressed={v.listening}
        aria-label={v.listening ? t('voice.stop') : t('voice.start', { lang: current.label })}
        title={v.listening ? t('voice.stop') : t('voice.start', { lang: current.label })}
        disabled={disabled}
        onClick={() => (v.listening ? v.stop() : v.start())}
        className={`grid size-9 place-items-center rounded-lg border transition disabled:opacity-40 ${
          v.listening ? 'animate-pulse border-red-400 bg-red-500/15 text-red-300' : 'border-line text-slate-300 hover:bg-white/10'
        }`}
      >
        {v.listening ? <Square className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
      </button>
      <span role="status" className="sr-only">
        {v.listening ? t('voice.listening') : ''}
      </span>
      {v.error && (
        <span role="alert" className="max-w-40 text-xs text-amber-300">
          {t(v.error)}
        </span>
      )}
    </div>
  )
}