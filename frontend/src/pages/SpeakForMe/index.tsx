import { useEffect, useMemo, useRef, useState } from 'react'
import { Expand, Maximize2, MessageCircle, Minimize2, Star, Volume2, VolumeX } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { useSettings } from '@/contexts/SettingsContext'
import { useActivity } from '@/hooks/useActivity'
import textToSpeechService from '@/services/textToSpeechService'
import storageService from '@/services/storageService'
import { SPEECH_LANGUAGES } from '@/config/app'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { TextArea, Field } from '@/components/ui/Input'
import { EmptyState, Alert } from '@/components/ui/Feedback'
import { CopyButton } from '@/components/shared/CopyButton'
import { cn } from '@/utils/helpers'

const PRESET_CATEGORIES = [
  {
    key: 'greetings',
    phrases: ['Hello!', 'Thank you.', 'Good morning.', 'Nice to meet you.'],
  },
  {
    key: 'needs',
    phrases: [
      'I am deaf. Please type your response.',
      'Could you speak more slowly?',
      'Please write that down.',
      'Could you repeat that?',
    ],
  },
  {
    key: 'out',
    phrases: [
      'I would like to order, please.',
      'How much does this cost?',
      'Where is the restroom?',
      'Could you help me, please?',
    ],
  },
] as const

const FAVOURITES_KEY = 'speak-for-me:favourites'
const CUSTOM_KEY = 'speak-for-me:custom'

export default function SpeakForMe() {
  const { t } = useI18n()
  const { settings, update } = useSettings()
  const { record } = useActivity()
  const [text, setText] = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const [favourites, setFavourites] = useState<string[]>(() => storageService.get<string[]>(FAVOURITES_KEY, []))
  const [customPhrases, setCustomPhrases] = useState<string[]>(() => storageService.get<string[]>(CUSTOM_KEY, []))
  const [speaking, setSpeaking] = useState(textToSpeechService.isSpeaking())
  const [voices, setVoices] = useState(() => textToSpeechService.getVoicesForLanguage(settings.ttsLanguage))
  const [category, setCategory] = useState<string>('needs')
  const fullscreenRef = useRef<HTMLDivElement | null>(null)

  const ttsSupported = textToSpeechService.isSupported()

  useEffect(() => {
    setVoices(textToSpeechService.getVoicesForLanguage(settings.ttsLanguage))
  }, [settings.ttsLanguage])

  useEffect(() => {
    const unsub = textToSpeechService.onStatusChange(() => setSpeaking(textToSpeechService.isSpeaking()))
    const unsubVoices = textToSpeechService.onVoicesChanged(() =>
      setVoices(textToSpeechService.getVoicesForLanguage(settings.ttsLanguage)),
    )
    return () => {
      unsub()
      unsubVoices()
    }
  }, [settings.ttsLanguage])

  useEffect(() => {
    storageService.set(FAVOURITES_KEY, favourites)
  }, [favourites])
  useEffect(() => {
    storageService.set(CUSTOM_KEY, customPhrases)
  }, [customPhrases])

  const activePhrases = useMemo(() => {
    const cat = PRESET_CATEGORIES.find((c) => c.key === category)
    return cat ? cat.phrases : []
  }, [category])

  const speak = async (phrase: string) => {
    if (!phrase.trim()) return
    const result = await textToSpeechService
      .speak(phrase, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => null)
    if (result === 'spoken') {
      record({
        moduleId: 'speak-for-me',
        activityType: 'phrase-spoken',
        title: 'Spoke a phrase',
        description: phrase.length > 80 ? `${phrase.slice(0, 80)}…` : phrase,
      })
    }
  }

  const stopSpeaking = () => textToSpeechService.stop()

  const toggleFavourite = (phrase: string) => {
    setFavourites((prev) => (prev.includes(phrase) ? prev.filter((p) => p !== phrase) : [...prev, phrase]))
  }

  const saveCustomPhrase = () => {
    const phrase = text.trim()
    if (!phrase || customPhrases.includes(phrase)) return
    setCustomPhrases((prev) => [...prev, phrase])
    record({
      moduleId: 'speak-for-me',
      activityType: 'phrase-saved',
      title: 'Saved a personal phrase',
      description: phrase.length > 80 ? `${phrase.slice(0, 80)}…` : phrase,
    })
  }

  const enterFullscreen = () => {
    setFullscreen(true)
    try {
      void fullscreenRef.current?.requestFullscreen?.()
    } catch {
      /* fullscreen API optional */
    }
  }

  const exitFullscreen = () => {
    setFullscreen(false)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
  }

  const mod = getModule('speak-for-me')

  if (fullscreen) {
    return (
      <div
        ref={fullscreenRef}
        className="fixed inset-0 z-50 bg-white flex flex-col items-center justify-center p-8"
        role="dialog"
        aria-label={t('modules.speak-for-me.fullscreenTitle')}
      >
        <p className="max-w-3xl text-center text-4xl sm:text-6xl font-extrabold leading-tight break-words text-ink">
          {text}
        </p>
        <Button className="mt-10" variant="secondary" size="lg" onClick={exitFullscreen}>
          <Minimize2 size={20} aria-hidden="true" />
          {t('modules.speak-for-me.exitFullscreen')}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.speak-for-me.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.speak-for-me.description')}</p>
        </div>
      </div>

      {!ttsSupported && <Alert tone="warning">{t('modules.speak-for-me.ttsUnsupported')}</Alert>}

      {/* Main input */}
      <Card>
        <CardHeader title={t('modules.speak-for-me.inputLabel')} icon={<MessageCircle size={22} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          <TextArea
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('modules.speak-for-me.inputPlaceholder')}
            aria-label={t('modules.speak-for-me.inputLabel')}
            className="text-xl"
          />
          <div className="mt-4 flex flex-wrap gap-3">
            <Button size="lg" onClick={() => void speak(text)} disabled={!text.trim() || !ttsSupported}>
              <Volume2 size={20} aria-hidden="true" />
              {t('modules.speak-for-me.speak')}
            </Button>
            <Button size="lg" variant="danger" onClick={stopSpeaking} disabled={!speaking}>
              <VolumeX size={20} aria-hidden="true" />
              {t('modules.speak-for-me.stopSpeaking')}
            </Button>
            <Button size="lg" variant="secondary" onClick={enterFullscreen} disabled={!text.trim()}>
              <Maximize2 size={20} aria-hidden="true" />
              {t('modules.speak-for-me.fullscreen')}
            </Button>
            <CopyButton text={text} className="!py-3 !px-4 !text-base" />
            <Button size="lg" variant="ghost" onClick={saveCustomPhrase} disabled={!text.trim()}>
              <Star size={20} aria-hidden="true" />
              {t('modules.speak-for-me.addPhrase')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Voice controls */}
      <Card>
        <CardHeader title={t('modules.speak-for-me.language')} />
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              id="sfm-tts-language"
              label={t('modules.speak-for-me.language')}
              value={settings.ttsLanguage}
              onChange={(e) => {
                update({ ttsLanguage: e.target.value, ttsVoiceURI: null })
              }}
            >
              {SPEECH_LANGUAGES.map((lang) => (
                <option key={lang.bcp47} value={lang.bcp47}>
                  {lang.label}
                </option>
              ))}
            </Select>
            <Select
              id="sfm-voice"
              label={t('modules.speak-for-me.voice')}
              value={settings.ttsVoiceURI ?? ''}
              onChange={(e) => update({ ttsVoiceURI: e.target.value || null })}
            >
              <option value="">{t('modules.speak-for-me.ttsVoiceNone')}</option>
              {voices.map((v) => (
                <option key={v.uri} value={v.uri}>
                  {v.name} ({v.lang})
                </option>
              ))}
              {voices.length === 0 && (
                <option value="" disabled>
                  {t('modules.speak-for-me.voiceNone')}
                </option>
              )}
            </Select>
            <Field label={t('modules.speak-for-me.speed')} htmlFor="sfm-rate">
              <div className="flex items-center gap-3 tap-target">
                <span className="text-sm text-ink-soft shrink-0" aria-hidden="true">
                  {t('modules.speak-for-me.speedSlow')}
                </span>
                <input
                  id="sfm-rate"
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.25}
                  value={settings.ttsRate}
                  onChange={(e) => update({ ttsRate: Number(e.target.value) })}
                  className="flex-1 accent-[#7250A8]"
                  aria-valuetext={`${settings.ttsRate}x`}
                />
                <span className="text-sm text-ink-soft shrink-0" aria-hidden="true">
                  {t('modules.speak-for-me.speedFast')}
                </span>
              </div>
            </Field>
          </div>
        </CardContent>
      </Card>

      {/* Presets */}
      <Card>
        <CardHeader title={t('modules.speak-for-me.presets')} />
        <CardContent>
          <div role="tablist" aria-label={t('modules.speak-for-me.presets')} className="flex flex-wrap gap-2.5 mb-4">
            {PRESET_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                role="tab"
                aria-selected={category === cat.key}
                onClick={() => setCategory(cat.key)}
                className={cn(
                  'rounded-xl px-4 py-2 font-semibold tap-target transition-colors',
                  category === cat.key ? 'bg-blue-soft text-ink' : 'bg-surface text-ink-soft hover:text-ink',
                )}
              >
                {cat.phrases[0]?.slice(0, 1)} {cat.key === 'greetings' ? '👋' : cat.key === 'needs' ? '💬' : '🛍️'} {cat.key}
              </button>
            ))}
          </div>
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {activePhrases.map((phrase) => (
              <li key={phrase} className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => setText(phrase)}
                  className="flex-1 min-w-0 text-left px-4 py-3 rounded-xl font-medium bg-surface hover:bg-blue-soft/60 active:bg-blue-soft transition-colors border border-ink/10 truncate"
                >
                  {phrase}
                </button>
                <button
                  type="button"
                  onClick={() => void speak(phrase)}
                  disabled={!ttsSupported}
                  aria-label={`${t('common.speak')}: ${phrase}`}
                  className="grid place-items-center w-11 rounded-xl bg-purple-deep text-white hover:bg-[#61439a] transition-colors disabled:opacity-40"
                >
                  <Volume2 size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleFavourite(phrase)}
                  aria-pressed={favourites.includes(phrase)}
                  aria-label={`${favourites.includes(phrase) ? 'Remove from' : 'Add to'} favourites: ${phrase}`}
                  className="grid place-items-center w-11 rounded-xl bg-surface border border-ink/10 hover:bg-yellow-soft/60 transition-colors"
                >
                  <Star
                    size={18}
                    aria-hidden="true"
                    className={favourites.includes(phrase) ? 'fill-[#8A6D1A] text-[#8A6D1A]' : 'text-ink-soft'}
                  />
                </button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Favourites */}
        <Card>
          <CardHeader title={t('modules.speak-for-me.favourites')} />
          <CardContent>
            {favourites.length === 0 ? (
              <EmptyState title={t('modules.speak-for-me.favouritesEmpty')} />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {favourites.map((phrase) => (
                  <li key={phrase} className="flex items-stretch gap-2">
                    <button
                      type="button"
                      onClick={() => setText(phrase)}
                      className="flex-1 min-w-0 text-left px-4 py-3 rounded-xl font-medium bg-yellow-soft/50 border border-ink/10 truncate"
                    >
                      {phrase}
                    </button>
                    <button
                      type="button"
                      onClick={() => void speak(phrase)}
                      disabled={!ttsSupported}
                      aria-label={`${t('common.speak')}: ${phrase}`}
                      className="grid place-items-center w-11 rounded-xl bg-purple-deep text-white hover:bg-[#61439a] transition-colors disabled:opacity-40"
                    >
                      <Volume2 size={18} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFavourite(phrase)}
                      aria-label={`Remove: ${phrase}`}
                      className="grid place-items-center w-11 rounded-xl bg-surface border border-ink/10 hover:bg-pink-soft/60 transition-colors"
                    >
                      <Star size={18} aria-hidden="true" className="fill-[#8A6D1A] text-[#8A6D1A]" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Custom phrases */}
        <Card>
          <CardHeader title={t('modules.speak-for-me.custom')} />
          <CardContent>
            {customPhrases.length === 0 ? (
              <EmptyState title={t('modules.speak-for-me.customEmpty')} />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {customPhrases.map((phrase) => (
                  <li key={phrase} className="flex items-stretch gap-2">
                    <button
                      type="button"
                      onClick={() => setText(phrase)}
                      className="flex-1 min-w-0 text-left px-4 py-3 rounded-xl font-medium bg-surface border border-ink/10 truncate"
                    >
                      {phrase}
                    </button>
                    <button
                      type="button"
                      onClick={() => void speak(phrase)}
                      disabled={!ttsSupported}
                      aria-label={`${t('common.speak')}: ${phrase}`}
                      className="grid place-items-center w-11 rounded-xl bg-purple-deep text-white hover:bg-[#61439a] transition-colors disabled:opacity-40"
                    >
                      <Volume2 size={18} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomPhrases((prev) => prev.filter((p) => p !== phrase))}
                      aria-label={`${t('common.delete')}: ${phrase}`}
                      className="grid place-items-center w-11 rounded-xl bg-surface border border-ink/10 hover:bg-pink-soft/60 transition-colors text-ink-soft"
                    >
                      <Expand size={18} aria-hidden="true" className="rotate-180" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Spoken response transcription area (Phase 3) */}
      <Card>
        <CardHeader
          title={t('modules.speak-for-me.spokenResponse')}
          description={t('modules.speak-for-me.spokenResponseHint')}
        />
        <CardContent>
          <EmptyState title={t('modules.speak-for-me.spokenResponseEmpty')} />
        </CardContent>
      </Card>
    </div>
  )
}
