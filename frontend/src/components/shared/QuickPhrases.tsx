import { useEffect, useState } from 'react'
import { Check, Copy, Volume2 } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import textToSpeechService from '@/services/textToSpeechService'
import { useSettings } from '@/contexts/SettingsContext'
import { copyToClipboard } from '@/utils/helpers'

/** A phrase card with working copy + speak actions. */
export function QuickPhrase({ phrase }: { phrase: string }) {
  const { t } = useI18n()
  const { settings } = useSettings()
  const [copied, setCopied] = useState(false)
  const ttsSupported = textToSpeechService.isSupported()

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const handleCopy = async () => {
    const ok = await copyToClipboard(phrase)
    if (ok) setCopied(true)
  }

  const handleSpeak = async () => {
    try {
      const result = await textToSpeechService.speak(phrase, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      if (result === 'unsupported') {
        // No TTS: still copy so the user gets something useful.
        void handleCopy()
      }
    } catch {
      void handleCopy()
    }
  }

  const labelBase = 'flex-1 min-w-0 text-left px-4 py-3 rounded-xl font-medium bg-surface hover:bg-lavender-soft/60 active:bg-lavender-soft transition-colors border border-ink/10'

  return (
    <li className="flex items-stretch gap-2">
      <button type="button" className={labelBase} onClick={handleCopy} aria-label={`${t('common.copy')}: ${phrase}`}>
        <span className="block truncate">{phrase}</span>
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? t('common.copied') : ''}
      </span>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`${t('common.copy')}: ${phrase}`}
        title={t('common.copy')}
        className="grid place-items-center w-11 rounded-xl bg-surface border border-ink/10 hover:bg-lavender-soft/60 transition-colors"
      >
        {copied ? <Check size={18} className="text-[#2E7D5B]" aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
      </button>
      {ttsSupported && (
        <button
          type="button"
          onClick={handleSpeak}
          aria-label={`${t('common.speak')}: ${phrase}`}
          title={t('common.speak')}
          className="grid place-items-center w-11 rounded-xl bg-purple-deep text-white hover:bg-[#61439a] transition-colors"
        >
          <Volume2 size={18} aria-hidden="true" />
        </button>
      )}
    </li>
  )
}

export function QuickPhrases({ phrases }: { phrases: string[] }) {
  return (
    <ul className="grid gap-2.5 sm:grid-cols-2">
      {phrases.map((phrase) => (
        <QuickPhrase key={phrase} phrase={phrase} />
      ))}
    </ul>
  )
}
