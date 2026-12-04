import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Copy,
  Maximize2,
  MessageCircle,
  MessagesSquare,
  Mic,
  MicOff,
  Minimize2,
  Pencil,
  Plus,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import textToSpeechService from '@/services/textToSpeechService'
import storageService from '@/services/storageService'
import activityService from '@/services/activityService'
import { api } from '@/services/api'
import { SPEECH_LANGUAGES } from '@/config/app'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Select } from '@/components/ui/Select'
import { TextArea } from '@/components/ui/Input'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { cn, copyToClipboard } from '@/utils/helpers'

type Mode = 'speak' | 'two-way' | 'phrases'

interface Phrase {
  id: string
  text: string
  category: string
  favourite: boolean
}

const LIBRARY_KEY = 'speak-for-me:library'
const PRESET_CATEGORIES: { key: string; phrases: string[] }[] = [
  {
    key: 'general',
    phrases: [
      'I am deaf. Please type your response.',
      'Could you speak more slowly?',
      'Please write that down.',
      'Could you repeat that?',
      'I communicate using sign language.',
    ],
  },
  {
    key: 'shopping',
    phrases: [
      'How much does this cost?',
      'Can I pay by card?',
      'Do you have this in stock?',
      'Where is the cashier?',
    ],
  },
  {
    key: 'restaurants',
    phrases: [
      'I would like to order this.',
      'Could I see the menu?',
      'Could you bring me the bill?',
    ],
  },
  {
    key: 'appointments',
    phrases: [
      'I communicate better through written text.',
      'Could you explain that again?',
      'When is my next appointment?',
      'Please write down the instructions.',
    ],
  },
  {
    key: 'transportation',
    phrases: ['Where should I wait?', 'How long will it take?', 'Is this the correct station?'],
  },
  {
    key: 'deliveries',
    phrases: [
      'Please send me a text message.',
      'Please leave the parcel at the agreed location.',
      'I will come to the door.',
    ],
  },
]

export default function SpeakForMe() {
  const { t } = useI18n()
  const mod = getModule('speak-for-me')
  const [mode, setMode] = useState<Mode>('speak')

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

      {/* Mode switch */}
      <div role="tablist" aria-label={t('modules.speak-for-me.name')} className="grid grid-cols-3 gap-2.5">
        {(
          [
            ['speak', t('modules.speak-for-me.modes.speak'), MessageCircle],
            ['two-way', t('modules.speak-for-me.modes.twoWay'), MessagesSquare],
            ['phrases', t('modules.speak-for-me.modes.phrases'), Star],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            aria-selected={mode === key}
            onClick={() => setMode(key)}
            className={cn(
              'flex flex-col sm:flex-row items-center justify-center gap-1.5 rounded-2xl px-3 py-3.5 font-bold tap-target transition-colors border-2 text-sm sm:text-base',
              mode === key ? 'bg-blue-soft border-purple-deep text-ink' : 'bg-surface border-transparent text-ink-soft hover:text-ink',
            )}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {mode === 'speak' && <SpeakMode />}
      {mode === 'two-way' && <TwoWayMode />}
      {mode === 'phrases' && <PhrasesMode />}
    </div>
  )
}

/* -- shared speak helper ---------------------------------------------------- */

function useSpeak() {
  const { settings } = useSettings()
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => {
    const unsub = textToSpeechService.onStatusChange(() => setSpeaking(textToSpeechService.isSpeaking()))
    return () => {
      unsub()
    }
  }, [])
  const speak = (text: string) => {
    if (!text.trim()) return
    void textToSpeechService
      .speak(text, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
  }
  const stop = () => textToSpeechService.stop()
  return { speak, stop, speaking, supported: textToSpeechService.isSupported() }
}

/* -- Mode A: Speak a Message ------------------------------------------------ */

function SpeakMode() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const { speak, stop, speaking, supported } = useSpeak()
  const [text, setText] = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenSize, setFullscreenSize] = useState<'lg' | 'xl' | 'xxl'>('xl')
  const [rewriteLoading, setRewriteLoading] = useState(false)
  const [rewriteResult, setRewriteResult] = useState<string | null>(null)
  const [rewriteError, setRewriteError] = useState<string | null>(null)
  const [aiEnabled, setAiEnabled] = useState(false)

  useEffect(() => {
    void api
      .capabilities()
      .then((caps) => setAiEnabled(caps.gemini === true))
      .catch(() => setAiEnabled(false))
  }, [])

  const rewrite = async (modeKey: string) => {
    if (!text.trim()) return
    setRewriteLoading(true)
    setRewriteError(null)
    setRewriteResult(null)
    try {
      const result = await api.post<{ message: string }>('/api/communication/rewrite', {
        message: text,
        mode: modeKey,
      })
      setRewriteResult(result.message)
    } catch {
      setRewriteError(t('modules.speak-for-me.aiUnavailable'))
    } finally {
      setRewriteLoading(false)
    }
  }

  if (fullscreen) {
    const sizeClass = { lg: 'text-4xl', xl: 'text-6xl', xxl: 'text-8xl' }[fullscreenSize]
    return (
      <div className="fixed inset-0 z-50 bg-white flex flex-col items-center justify-center p-8" role="dialog" aria-label={t('modules.speak-for-me.fullscreenTitle')}>
        <p className={cn('max-w-4xl text-center font-extrabold leading-tight break-words text-ink', sizeClass)}>{text}</p>
        <div className="absolute bottom-8 flex flex-wrap justify-center gap-3">
          <Button variant="secondary" onClick={() => setFullscreenSize(fullscreenSize === 'lg' ? 'xl' : fullscreenSize === 'xl' ? 'xxl' : 'lg')}>
            {t('modules.speak-for-me.adjustSize')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => setFullscreen(false)}>
            <Minimize2 size={20} aria-hidden="true" />
            {t('modules.speak-for-me.exitFullscreen')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Card>
      <CardHeader title={t('modules.speak-for-me.inputLabel')} icon={<MessageCircle size={22} aria-hidden="true" className="text-purple-deep" />} />
      <CardContent>
        {!supported && <Alert tone="warning">{t('modules.speak-for-me.ttsUnsupported')}</Alert>}
        <TextArea
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('modules.speak-for-me.inputPlaceholder')}
          aria-label={t('modules.speak-for-me.inputLabel')}
          className="text-xl"
        />
        <div className="mt-4 flex flex-wrap gap-3">
          <Button size="lg" onClick={() => speak(text)} disabled={!text.trim() || !supported}>
            <Volume2 size={22} aria-hidden="true" />
            {t('modules.speak-for-me.speak')}
          </Button>
          <Button size="lg" variant="danger" onClick={stop} disabled={!speaking}>
            <VolumeX size={22} aria-hidden="true" />
            {t('modules.speak-for-me.stopSpeaking')}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setFullscreen(true)} disabled={!text.trim()}>
            <Maximize2 size={22} aria-hidden="true" />
            {t('modules.speak-for-me.fullscreen')}
          </Button>
          <Button
            size="lg"
            variant="ghost"
            onClick={async () => {
              await copyToClipboard(text)
            }}
            disabled={!text.trim()}
          >
            <Copy size={22} aria-hidden="true" />
            {t('common.copy')}
          </Button>
        </div>

        {/* Voice + speed controls */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Select
            id="sfm-tts-lang"
            label={t('modules.speak-for-me.language')}
            value={settings.ttsLanguage}
            disabled
          >
            {SPEECH_LANGUAGES.map((l) => (
              <option key={l.bcp47} value={l.bcp47}>
                {l.label}
              </option>
            ))}
          </Select>
          <p className="text-sm text-ink-soft self-end">{t('modules.speak-for-me.voiceHint')}</p>
        </div>

        {/* AI writing help */}
        <div className="mt-6 rounded-2xl border border-lavender-soft bg-lavender-soft/25 p-4">
          <p className="font-bold text-ink flex items-center gap-2">
            <Sparkles size={18} aria-hidden="true" className="text-purple-deep" />
            {t('modules.speak-for-me.aiHelp')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2.5">
            {(['improve', 'clearer', 'polite', 'shorten'] as const).map((modeKey) => (
              <Button
                key={modeKey}
                variant="secondary"
                size="sm"
                onClick={() => void rewrite(modeKey)}
                disabled={!aiEnabled || !text.trim() || rewriteLoading}
              >
                {t(`modules.speak-for-me.rewriteModes.${modeKey}`)}
              </Button>
            ))}
          </div>
          {!aiEnabled && <p className="mt-2 text-sm text-ink-soft">{t('modules.speak-for-me.aiUnavailable')}</p>}
          {rewriteLoading && <p className="mt-2 text-sm text-ink-soft">{t('common.loading')}</p>}
          {rewriteError && <p className="mt-2 text-sm text-ink-soft">{rewriteError}</p>}
          {rewriteResult && (
            <div className="mt-3 rounded-xl bg-white p-4">
              <p className="text-lg text-ink leading-relaxed">{rewriteResult}</p>
              <div className="mt-3 flex gap-2.5">
                <Button
                  size="sm"
                  onClick={() => {
                    setText(rewriteResult)
                    setRewriteResult(null)
                  }}
                >
                  {t('modules.speak-for-me.useRewrite')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setRewriteResult(null)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/* -- Mode B: Two-Way Conversation -------------------------------------------- */

function TwoWayMode() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const { speak, stop, speaking } = useSpeak()
  const speech = useSpeechRecognition()
  const [draft, setDraft] = useState('')
  const transcriptRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (transcriptRef.current) transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight
  }, [speech.segments, speech.interim])

  const send = () => {
    const text = draft.trim()
    if (!text) return
    speech.addTypedSegment(text, 'you')
    // Speak while recognition is paused to avoid feedback loops.
    const wasListening = speech.status === 'listening'
    if (wasListening) speech.pause()
    speak(text)
    if (wasListening) speech.resume()
    setDraft('')
    activityService.record({
      moduleId: 'speak-for-me',
      activityType: 'message-spoken',
      title: 'Spoke a message (two-way)',
      description: text.length > 80 ? `${text.slice(0, 80)}…` : text,
    })
  }

  const statusPill = speech.status === 'listening' ? 'on' : speech.status === 'denied' || speech.status === 'unsupported' ? 'error' : 'off'

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          title={t('modules.speak-for-me.twoWay.title')}
          description={t('modules.speak-for-me.twoWay.hint')}
          icon={<MessagesSquare size={20} aria-hidden="true" className="text-purple-deep" />}
          actions={<StatusPill state={statusPill as 'on' | 'off' | 'error'} pulse={speech.status === 'listening'}>{speech.status === 'listening' ? t('modules.speak-for-me.twoWay.listening') : t('modules.speak-for-me.twoWay.notListening')}</StatusPill>}
        />
        <CardContent>
          <div className="flex flex-wrap gap-3">
            {speech.status === 'listening' ? (
              <>
                <Button variant="secondary" onClick={speech.pause}>
                  <MicOff size={18} aria-hidden="true" />
                  {t('modules.speak-for-me.twoWay.pauseListening')}
                </Button>
                <Button variant="danger" onClick={speech.stop}>
                  {t('modules.speak-for-me.twoWay.stopListening')}
                </Button>
              </>
            ) : (
              <Button onClick={() => void speech.start(settings.speechLanguage)} disabled={!speech.supported}>
                <Mic size={18} aria-hidden="true" />
                {t('modules.speak-for-me.twoWay.startListening')}
              </Button>
            )}
            {speaking && (
              <Button variant="danger" onClick={stop}>
                <VolumeX size={18} aria-hidden="true" />
                {t('modules.speak-for-me.stopSpeaking')}
              </Button>
            )}
          </div>
          {!speech.supported && <p className="mt-3 text-sm text-ink-soft">{t('modules.talk-together.recognitionUnsupported')}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="relative">
          <div
            ref={transcriptRef}
            className="h-[40vh] overflow-y-auto flex flex-col gap-2 pr-2"
            aria-live="polite"
            aria-label={t('modules.speak-for-me.twoWay.title')}
          >
            {speech.segments.length === 0 && !speech.interim && (
              <EmptyState title={t('modules.speak-for-me.twoWay.empty')} />
            )}
            {speech.segments.map((segment) => {
              const isUser = segment.source === 'typed'
              return (
                <div
                  key={segment.id}
                  className={cn(
                    'max-w-[85%] rounded-2xl px-4 py-2.5',
                    isUser ? 'self-end bg-purple-deep text-white' : 'self-start bg-surface border border-ink/10',
                  )}
                >
                  <p className="text-lg leading-relaxed">{segment.text}</p>
                  <p className={cn('mt-1 text-xs', isUser ? 'text-white/70' : 'text-ink-soft')}>
                    {isUser ? t('modules.talk-together.you') : t('modules.speak-for-me.twoWay.them')}
                  </p>
                </div>
              )
            })}
            {speech.interim && (
              <div className="self-start max-w-[85%] rounded-2xl px-4 py-2.5 bg-surface/60 border border-dashed border-ink/15">
                <p className="text-lg leading-relaxed text-ink-soft italic">{speech.interim}…</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <TextArea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            placeholder={t('modules.speak-for-me.twoWay.inputPlaceholder')}
            aria-label={t('modules.speak-for-me.inputLabel')}
            className="text-lg"
          />
          <div className="mt-3">
            <Button onClick={send} disabled={!draft.trim()}>
              <Send size={18} aria-hidden="true" />
              {t('modules.speak-for-me.twoWay.speakAndSend')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/* -- Mode C: Quick Phrases ---------------------------------------------------- */

function PhrasesMode() {
  const { t } = useI18n()
  const { speak, supported } = useSpeak()
  const [category, setCategory] = useState<string>('general')
  const [library, setLibrary] = useState<Phrase[]>(() => {
    const stored = storageService.get<Phrase[]>(LIBRARY_KEY, [])
    if (stored.length) return stored
    // First run: seed the library from presets, ids deterministic.
    const seeded: Phrase[] = []
    PRESET_CATEGORIES.forEach((cat) => {
      cat.phrases.forEach((text, i) => {
        seeded.push({ id: `preset-${cat.key}-${i}`, text, category: cat.key, favourite: false })
      })
    })
    storageService.set(LIBRARY_KEY, seeded)
    return seeded
  })
  const [search, setSearch] = useState('')
  const [showFavourites, setShowFavourites] = useState(false)
  const [newPhrase, setNewPhrase] = useState('')
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [fullscreenText, setFullscreenText] = useState<string | null>(null)
  const [fullscreenSize, setFullscreenSize] = useState<'lg' | 'xl' | 'xxl'>('xl')

  useEffect(() => {
    storageService.set(LIBRARY_KEY, library)
  }, [library])

  const visible = useMemo(() => {
    let items = library
    if (showFavourites) items = items.filter((p) => p.favourite)
    if (search.trim()) {
      const q = search.toLowerCase()
      items = items.filter((p) => p.text.toLowerCase().includes(q))
    } else if (!showFavourites) {
      items = items.filter((p) => p.category === category || p.category === 'personal')
    }
    return items
  }, [library, showFavourites, search, category])

  const toggleFavourite = (id: string) => {
    setLibrary((prev) => prev.map((p) => (p.id === id ? { ...p, favourite: !p.favourite } : p)))
  }

  const addPhrase = () => {
    const text = newPhrase.trim()
    if (!text) return
    setLibrary((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        text,
        category: 'personal',
        favourite: false,
      },
    ])
    setNewPhrase('')
    activityService.record({
      moduleId: 'speak-for-me',
      activityType: 'phrase-created',
      title: 'Created a personal phrase',
      description: text.length > 80 ? `${text.slice(0, 80)}…` : text,
    })
  }

  const saveEdit = () => {
    const text = editText.trim()
    if (!editId || !text) return
    setLibrary((prev) => prev.map((p) => (p.id === editId ? { ...p, text } : p)))
    setEditId(null)
    setEditText('')
  }

  const removePhrase = (id: string) => {
    setLibrary((prev) => prev.filter((p) => p.id !== id))
  }

  if (fullscreenText) {
    const sizeClass = { lg: 'text-4xl', xl: 'text-6xl', xxl: 'text-8xl' }[fullscreenSize]
    return (
      <div className="fixed inset-0 z-50 bg-white flex flex-col items-center justify-center p-8" role="dialog" aria-label={t('modules.speak-for-me.fullscreenTitle')}>
        <p className={cn('max-w-4xl text-center font-extrabold leading-tight break-words text-ink', sizeClass)}>{fullscreenText}</p>
        <div className="absolute bottom-8 flex flex-wrap justify-center gap-3">
          <Button variant="secondary" onClick={() => setFullscreenSize(fullscreenSize === 'lg' ? 'xl' : fullscreenSize === 'xl' ? 'xxl' : 'lg')}>
            {t('modules.speak-for-me.adjustSize')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => setFullscreenText(null)}>
            <Minimize2 size={20} aria-hidden="true" />
            {t('modules.speak-for-me.exitFullscreen')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="!py-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-56">
              <Search size={18} aria-hidden="true" className="text-ink-soft shrink-0" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('modules.speak-for-me.search')}
                aria-label={t('modules.speak-for-me.search')}
                className="w-full rounded-xl border border-ink/15 px-4 py-2.5 text-base focus:border-purple-deep"
              />
            </div>
            <Button
              variant={showFavourites ? 'primary' : 'secondary'}
              onClick={() => setShowFavourites(!showFavourites)}
              aria-pressed={showFavourites}
            >
              <Star size={18} aria-hidden="true" className={showFavourites ? 'fill-white' : ''} />
              {t('modules.speak-for-me.favourites')}
            </Button>
          </div>
          {!showFavourites && !search && (
            <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label={t('modules.speak-for-me.phrases')}>
              {[...PRESET_CATEGORIES.map((c) => c.key), 'personal'].map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={category === key}
                  onClick={() => setCategory(key)}
                  className={cn(
                    'rounded-xl px-4 py-2 font-semibold tap-target transition-colors',
                    category === key ? 'bg-blue-soft text-ink' : 'bg-surface text-ink-soft hover:text-ink',
                  )}
                >
                  {t(`modules.speak-for-me.categories.${key}`)}
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          {visible.length === 0 ? (
            <EmptyState title={showFavourites ? t('modules.speak-for-me.favouritesEmpty') : t('modules.speak-for-me.noPhrases')} />
          ) : (
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {visible.map((phrase) => (
                <li key={phrase.id} className="rounded-2xl border border-ink/10 bg-surface/50 p-3">
                  {editId === phrase.id ? (
                    <div className="flex items-stretch gap-2">
                      <input
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEdit()
                        }}
                        className="flex-1 rounded-xl border border-ink/15 px-3 py-2 text-base focus:border-purple-deep"
                        aria-label={t('modules.speak-for-me.editPhrase')}
                      />
                      <Button size="sm" onClick={saveEdit}>
                        {t('common.save')}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditId(null)}>
                        {t('common.cancel')}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <p className="text-lg text-ink leading-relaxed px-1">{phrase.text}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Button size="sm" onClick={() => speak(phrase.text)} disabled={!supported}>
                          <Volume2 size={16} aria-hidden="true" />
                          {t('common.speak')}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await copyToClipboard(phrase.text)
                          }}
                        >
                          <Copy size={16} aria-hidden="true" />
                          {t('common.copy')}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setFullscreenText(phrase.text)}>
                          <Maximize2 size={16} aria-hidden="true" />
                          <span className="sr-only">{t('modules.speak-for-me.fullscreen')}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => toggleFavourite(phrase.id)}
                          aria-pressed={phrase.favourite}
                          aria-label={`${phrase.favourite ? 'Remove from' : 'Add to'} favourites`}
                        >
                          <Star size={16} aria-hidden="true" className={phrase.favourite ? 'fill-[#8A6D1A] text-[#8A6D1A]' : ''} />
                        </Button>
                        {phrase.category === 'personal' && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditId(phrase.id)
                                setEditText(phrase.text)
                              }}
                              aria-label={t('modules.speak-for-me.editPhrase')}
                            >
                              <Pencil size={16} aria-hidden="true" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => removePhrase(phrase.id)} aria-label={`${t('common.delete')}: ${phrase.text}`}>
                              <Trash2 size={16} aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Add a personal phrase */}
      <Card>
        <CardHeader title={t('modules.speak-for-me.addPhrase')} />
        <CardContent>
          <div className="flex items-stretch gap-2">
            <input
              value={newPhrase}
              onChange={(e) => setNewPhrase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addPhrase()
              }}
              placeholder={t('modules.speak-for-me.addPhrasePlaceholder')}
              aria-label={t('modules.speak-for-me.addPhrase')}
              className="flex-1 rounded-xl border border-ink/15 px-4 py-2.5 text-base focus:border-purple-deep"
            />
            <Button onClick={addPhrase} disabled={!newPhrase.trim()}>
              <Plus size={18} aria-hidden="true" />
              {t('common.save')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
