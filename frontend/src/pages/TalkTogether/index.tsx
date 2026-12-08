import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  Copy,
  Download,
  Hand,
  Languages,
  MessageSquare,
  Pause,
  Play,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { LANGUAGE_CHOICES, MIX_LANGUAGE_CODE } from '@/services/speechRecognitionService'
import textToSpeechService from '@/services/textToSpeechService'
import activityService from '@/services/activityService'
import { api } from '@/services/api'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Select } from '@/components/ui/Select'
import { TextInput, TextArea } from '@/components/ui/Input'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { isQuestion } from '@/utils/highlighting'
import { formatDuration, formatTimestamp, cn } from '@/utils/helpers'
import { inferTranscriptLanguage } from '@/utils/transcriptLanguage'
import { toSimplifiedChinese } from '@/utils/chineseScript'
import type { LanguageCode } from '@/types'

type Phase = 'setup' | 'live' | 'ended'

interface SummaryPayload {
  insufficient?: boolean
  topic?: string | null
  overview?: string | null
  key_points?: string[]
  decisions?: string[]
  proposed_plans?: string[]
  important_dates?: string[]
  questions_for_user?: string[]
  action_items?: string[]
  unresolved_questions?: string[]
}

interface AskAnswer {
  answer: string
  found: boolean
  supporting_excerpts: { segment_id: string; excerpt: string; timestamp: string }[]
}

type AskIntent = 'missed' | 'decided' | 'questions_for_user' | 'dates' | 'everything'
const AI_REQUEST_TIMEOUT_MS = 35_000

const CATCH_UP_RANGES = [
  { key: '1', minutes: 1 },
  { key: '5', minutes: 5 },
  { key: '10', minutes: 10 },
  { key: 'all', minutes: null },
] as const

export default function TalkTogether() {
  const { t, language } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('talk-together')
  const speech = useSpeechRecognition({ normalizeSpeechText: toSimplifiedChinese })
  const [phase, setPhase] = useState<Phase>('setup')
  const [recognitionLanguage, setRecognitionLanguage] = useState(MIX_LANGUAGE_CODE)
  const [responseDraft, setResponseDraft] = useState('')
  const [speakPending, setSpeakPending] = useState(false)
  const [speakError, setSpeakError] = useState(false)
  const [summary, setSummary] = useState<SummaryPayload | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [askDraft, setAskDraft] = useState('')
  const [askAnswer, setAskAnswer] = useState<AskAnswer | null>(null)
  const [askLoading, setAskLoading] = useState(false)
  const [aiEnabled, setAiEnabled] = useState(false)
  const [newCaptionIndicator, setNewCaptionIndicator] = useState(false)
  const [catchUpOpen, setCatchUpOpen] = useState(false)
  const [translations, setTranslations] = useState<Record<string, { text: string; target: LanguageCode }>>({})
  const [visibleTranslations, setVisibleTranslations] = useState<Set<string>>(new Set())
  const [translatingSegments, setTranslatingSegments] = useState<Set<string>>(new Set())
  const [translationErrors, setTranslationErrors] = useState<Set<string>>(new Set())
  const [translationProgress, setTranslationProgress] = useState<{ done: number; total: number } | null>(null)
  const [autoTranslateEnabled, setAutoTranslateEnabled] = useState(false)

  const transcriptRef = useRef<HTMLDivElement | null>(null)
  const pinnedToBottom = useRef(true)
  const inFlightTranslationKeys = useRef(new Set<string>())

  // Check AI availability once the live phase starts.
  useEffect(() => {
    if (phase !== 'live') return
    void api
      .capabilities()
      .then((caps) => setAiEnabled(caps.gemini === true))
      .catch(() => setAiEnabled(false))
  }, [phase])

  // Auto-scroll: follow new captions unless the user scrolled up.
  const onTranscriptScroll = () => {
    const el = transcriptRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    pinnedToBottom.current = atBottom
    if (atBottom) setNewCaptionIndicator(false)
  }

  useEffect(() => {
    if (pinnedToBottom.current && transcriptRef.current) {
      transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight
      setNewCaptionIndicator(false)
    } else if (speech.segments.length > 0) {
      setNewCaptionIndicator(true)
    }
  }, [speech.segments, speech.interim])

  const startConversation = () => {
    setPhase('live')
    void speech.start(recognitionLanguage)
  }

  const changeRecognitionLanguage = (nextLanguage: string) => {
    setRecognitionLanguage(nextLanguage)
    if (phase === 'live') speech.setLanguage(nextLanguage)
  }

  const endConversation = () => {
    speech.stop()
    setPhase('ended')
    // Keep the transcript on screen immediately; prepare its final summary
    // through a separate request in the background.
    void fetchSummary(null)
    activityService.record({
      moduleId: 'talk-together',
      activityType: 'conversation-session',
      title: 'Conversation ended',
      description: `${speech.segments.length} segments over ${formatDuration(speech.elapsed)}.`,
      metadata: { segments: speech.segments.length, seconds: Math.round(speech.elapsed) },
    })
  }

  const sendResponse = () => {
    const text = responseDraft.trim()
    if (!text) return
    speech.addTypedSegment(text, 'you')
    setResponseDraft('')
  }

  const speakResponse = async () => {
    const text = responseDraft.trim()
    if (!text || speakPending) return
    setSpeakPending(true)
    setSpeakError(false)
    // Pause recognition while speaking so our own TTS output is not
    // recognised back into the transcript (echo-loop prevention).
    const wasListening = speech.status === 'listening'
    if (wasListening) speech.pause()
    try {
      const result = await textToSpeechService.speak(text, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      if (result !== 'spoken') {
        setSpeakError(true)
        return
      }
      speech.addTypedSegment(text, 'you')
      setResponseDraft('')
    } catch {
      setSpeakError(true)
    } finally {
      setSpeakPending(false)
      if (wasListening) speech.resume()
    }
  }

  const exportTranscript = () => {
    const lines = speech.segments.map((s) => {
      const ts = new Date(s.timestamp).toLocaleTimeString()
      return `[${ts}] ${s.text}`
    })
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `intheloop-conversation-${new Date().toISOString().slice(0, 10)}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  const copyTranscript = () => {
    void navigator.clipboard?.writeText(speech.segments.map((s) => s.text).join('\n'))
  }

  // -- AI: Catch Me Up + Ask -------------------------------------------------

  const finalSegments = () => speech.segments.filter((s) => s.isFinal)

  const fetchSummary = async (minutes: number | null) => {
    const segments = finalSegments()
    if (segments.length === 0) {
      setSummary({ insufficient: true })
      setSummaryError(null)
      setAskAnswer(null)
      return
    }
    setSummaryLoading(true)
    setSummaryError(null)
    setAskAnswer(null)
    try {
      const sinceMs = minutes === null ? undefined : Math.max(0, (speech.elapsed - minutes * 60) * 1000)
      const endpoint = minutes === null
        ? '/api/conversations/summarise'
        : '/api/conversations/catch-up'
      const result = await api.post<{ summary: SummaryPayload }>(endpoint, {
        segments,
        ...(sinceMs === undefined ? {} : { sinceMs }),
        outputLanguage: settings.language,
      }, undefined, AI_REQUEST_TIMEOUT_MS)
      setSummary(result.summary)
    } catch (err) {
      const status = (err as { status?: number }).status
      setSummaryError(status === 503 ? t('modules.talk-together.aiUnavailable') : t('modules.talk-together.aiRequestFailed'))
    } finally {
      setSummaryLoading(false)
    }
  }

  const askQuestion = async (question?: string, intent?: AskIntent) => {
    const q = (question ?? askDraft).trim()
    if (!q) return
    setAskLoading(true)
    setSummaryError(null)
    setSummary(null)
    setAskDraft('')
    try {
      const result = await api.post<{ answer: AskAnswer }>('/api/conversations/ask', {
        segments: finalSegments(),
        question: q,
        ...(intent ? { intent } : {}),
        outputLanguage: settings.language,
      }, undefined, AI_REQUEST_TIMEOUT_MS)
      setAskAnswer(result.answer)
    } catch (err) {
      const status = (err as { status?: number }).status
      setSummaryError(status === 503 ? t('modules.talk-together.aiUnavailable') : t('modules.talk-together.aiRequestFailed'))
    } finally {
      setAskLoading(false)
    }
  }

  const suggestedQuestions = [
    { text: t('modules.talk-together.suggestedQuestions.missed'), intent: 'missed' as const },
    { text: t('modules.talk-together.suggestedQuestions.decided'), intent: 'decided' as const },
    { text: t('modules.talk-together.suggestedQuestions.forMe'), intent: 'questions_for_user' as const },
    { text: t('modules.talk-together.suggestedQuestions.dates'), intent: 'dates' as const },
    { text: t('modules.talk-together.suggestedQuestions.everything'), intent: 'everything' as const },
  ]

  const translatableSegments = speech.segments.filter((segment) => {
    if (segment.source !== 'speech') return false
    const sourceLanguage = inferTranscriptLanguage(segment.text, segment.language ?? recognitionLanguage)
    return sourceLanguage !== language && (sourceLanguage === 'ms' || sourceLanguage === 'zh' || sourceLanguage === 'yue')
  })
  const translateSegmentsInBatches = useCallback(async (segments: typeof translatableSegments) => {
    const targetLanguage = language
    const cachedKeys = segments
      .map((segment) => `${targetLanguage}:${segment.id}`)
      .filter((key) => translations[key])
    if (cachedKeys.length > 0) setVisibleTranslations((current) => new Set([...current, ...cachedKeys]))

    const pendingSegments = segments.filter((segment) => {
      const key = `${targetLanguage}:${segment.id}`
      return !translations[key] && !inFlightTranslationKeys.current.has(key)
    })
    if (pendingSegments.length === 0 || translationProgress !== null) return

    const pendingKeys = pendingSegments.map((segment) => `${targetLanguage}:${segment.id}`)
    pendingKeys.forEach((key) => inFlightTranslationKeys.current.add(key))
    setTranslationProgress({ done: 0, total: pendingSegments.length })
    try {
      for (let offset = 0; offset < pendingSegments.length; offset += 50) {
        const batch = pendingSegments.slice(offset, offset + 50)
        const keys = batch.map((segment) => `${targetLanguage}:${segment.id}`)
        setTranslationErrors((current) => {
          const next = new Set(current)
          keys.forEach((key) => next.delete(key))
          return next
        })
        try {
          const result = await api.post<{ translations: string[] }>('/api/translate', {
            outputLanguage: targetLanguage,
            texts: batch.map((segment) => segment.text),
          }, undefined, AI_REQUEST_TIMEOUT_MS)
          if (result.translations?.length !== batch.length || result.translations.some((text) => !text)) {
            throw new Error('translation-count-mismatch')
          }
          setTranslations((current) => {
            const next = { ...current }
            batch.forEach((_, index) => {
              next[keys[index]] = { text: result.translations[index], target: targetLanguage }
            })
            return next
          })
          setVisibleTranslations((current) => new Set([...current, ...keys]))
        } catch {
          setTranslationErrors((current) => new Set([...current, ...keys]))
        }
        setTranslationProgress({ done: Math.min(offset + batch.length, pendingSegments.length), total: pendingSegments.length })
      }
    } finally {
      pendingKeys.forEach((key) => inFlightTranslationKeys.current.delete(key))
      setTranslationProgress(null)
    }
  }, [language, translationProgress, translations])

  // Once enabled, translate newly arriving Malay/Chinese/Cantonese captions
  // after they are finalized. This stays active across pause/resume.
  useEffect(() => {
    if (!autoTranslateEnabled || !aiEnabled || phase !== 'live' || translationProgress !== null || translatingSegments.size > 0) return
    const pending = translatableSegments.filter((segment) => {
      const key = `${language}:${segment.id}`
      return !translations[key] && !translationErrors.has(key) && !inFlightTranslationKeys.current.has(key)
    })
    if (pending.length > 0) void translateSegmentsInBatches(pending)
  }, [
    autoTranslateEnabled,
    aiEnabled,
    phase,
    speech.segments,
    recognitionLanguage,
    language,
    translations,
    translationErrors,
    translationProgress,
    translatingSegments,
    translateSegmentsInBatches,
  ])

  const handleTranslateAll = () => {
    if (phase === 'live') {
      if (autoTranslateEnabled) {
        setAutoTranslateEnabled(false)
      } else {
        setTranslationErrors(new Set())
        const cachedKeys = translatableSegments
          .map((segment) => `${language}:${segment.id}`)
          .filter((key) => Boolean(translations[key]))
        if (cachedKeys.length > 0) setVisibleTranslations((current) => new Set([...current, ...cachedKeys]))
        setAutoTranslateEnabled(true)
      }
      return
    }
    void translateSegmentsInBatches(translatableSegments)
  }

  const renderTranslateAllButton = () => (
    <Button
      variant="secondary"
      size="sm"
      disabled={
        ((translationProgress !== null || translatingSegments.size > 0) && !autoTranslateEnabled) ||
        (!aiEnabled && !autoTranslateEnabled) ||
        (phase === 'ended' && translatableSegments.length === 0 && !autoTranslateEnabled)
      }
      onClick={handleTranslateAll}
    >
      <Languages size={17} aria-hidden="true" />
      {translationProgress
        ? `${t('modules.talk-together.translatingAll')} ${translationProgress.done}/${translationProgress.total}`
        : phase === 'live'
          ? autoTranslateEnabled
            ? t('modules.talk-together.autoTranslateOn')
            : t('modules.talk-together.translateAllKeepOn')
          : t('modules.talk-together.translateAll')}
    </Button>
  )

  const toggleTranslation = async (segment: (typeof speech.segments)[number]) => {
    const key = `${language}:${segment.id}`
    if (visibleTranslations.has(key)) {
      setVisibleTranslations((current) => {
        const next = new Set(current)
        next.delete(key)
        return next
      })
      return
    }
    if (translations[key]) {
      setVisibleTranslations((current) => new Set(current).add(key))
      return
    }

    setTranslatingSegments((current) => new Set(current).add(key))
    inFlightTranslationKeys.current.add(key)
    setTranslationErrors((current) => {
      const next = new Set(current)
      next.delete(key)
      return next
    })
    try {
      const result = await api.post<{ translations: string[] }>('/api/translate', {
        outputLanguage: language,
        texts: [segment.text],
      }, undefined, AI_REQUEST_TIMEOUT_MS)
      const translatedText = result.translations?.[0]
      if (!translatedText) throw new Error('translation-empty')
      setTranslations((current) => ({ ...current, [key]: { text: translatedText, target: language } }))
      setVisibleTranslations((current) => new Set(current).add(key))
    } catch {
      setTranslationErrors((current) => new Set(current).add(key))
    } finally {
      inFlightTranslationKeys.current.delete(key)
      setTranslatingSegments((current) => {
        const next = new Set(current)
        next.delete(key)
        return next
      })
    }
  }

  const translationTargetLabel: Record<LanguageCode, string> = {
    en: t('modules.talk-together.translationTargetEnglish'),
    ms: t('modules.talk-together.translationTargetMalay'),
    zh: t('modules.talk-together.translationTargetChinese'),
  }

  const renderSegment = (segment: (typeof speech.segments)[number]) => {
    const isUser = segment.source === 'typed'
    const isQ = isQuestion(segment.text)
    const sourceLanguage = segment.language
      ? inferTranscriptLanguage(segment.text, segment.language)
      : inferTranscriptLanguage(segment.text, recognitionLanguage)
    const appearsEnglishInMix = recognitionLanguage === MIX_LANGUAGE_CODE && sourceLanguage === 'unknown' && language === 'en'
    const showTranslationOption = !isUser && sourceLanguage !== language && !appearsEnglishInMix
    const translationKey = `${language}:${segment.id}`
    const translation = translations[translationKey]
    const translationVisible = visibleTranslations.has(translationKey)
    const translating = translatingSegments.has(translationKey)
    const translationError = translationErrors.has(translationKey)
    return (
      <div
        key={segment.id}
        className={cn(
          'max-w-[85%] rounded-2xl px-4 py-2.5',
          isUser ? 'self-end bg-purple-deep text-white' : 'self-start bg-surface border border-ink/10',
        )}
      >
        <p className={cn('text-lg leading-relaxed', isUser ? 'text-white' : 'text-ink')}>{segment.text}</p>
        <p className={cn('mt-1 text-xs', isUser ? 'text-white/70' : 'text-ink-soft')}>
          {isUser
            ? t('modules.talk-together.you')
          : `${formatTimestamp(segment.timestamp, language)}${segment.language && segment.language !== MIX_LANGUAGE_CODE && recognitionLanguage === MIX_LANGUAGE_CODE ? ` · ${segment.language}` : ''}`}
          {isQ && !isUser && <span className="ml-2">· {t('modules.talk-together.possibleQuestion')}</span>}
        </p>
        {showTranslationOption && (
          <div className="mt-2 border-t border-ink/10 pt-2">
            <Button
              variant="ghost"
              size="sm"
              className="min-h-9 px-2 text-sm"
              disabled={!aiEnabled || translating || translationProgress !== null}
              aria-expanded={translationVisible}
              onClick={() => void toggleTranslation(segment)}
            >
              {translating
                ? t('modules.talk-together.translating')
                : translationVisible
                  ? t('modules.talk-together.hideTranslation')
                  : translation
                    ? t('modules.talk-together.showTranslation')
                    : t(`modules.talk-together.translateTo.${language}`)}
            </Button>
            {translationError && (
              <p className="mt-1 text-sm text-danger" role="status">
                {t('modules.talk-together.translationFailed')}
              </p>
            )}
            {translationVisible && translation && (
              <div className="mt-2 rounded-xl bg-lavender-soft/60 px-3 py-2" lang={translation.target}>
                <p className="text-xs font-semibold text-ink-soft">
                  {t('modules.talk-together.translationLabel')} · {translationTargetLabel[translation.target]}
                </p>
                <p className="mt-1 text-base leading-relaxed text-ink">{translation.text}</p>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  // -- SETUP phase (minimal: consent + start) ---------------------------------

  if (phase === 'setup') {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex items-start gap-4">
          <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
            <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-2xl font-extrabold text-ink">{t('modules.talk-together.name')}</h2>
            <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.talk-together.description')}</p>
          </div>
        </div>

        <Alert tone="info">
          <p>{t('modules.talk-together.consentReminder')}</p>
        </Alert>

        {!speech.supportsLanguage(recognitionLanguage) && (
          <Alert tone="warning">{t('modules.talk-together.recognitionUnsupported')}</Alert>
        )}

        <Card>
          <CardContent>
            <div className="mb-4 max-w-sm">
              <Select
                label={t('modules.talk-together.recognitionLanguage')}
                value={recognitionLanguage}
                onChange={(event) => setRecognitionLanguage(event.target.value)}
              >
                {LANGUAGE_CHOICES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.code === MIX_LANGUAGE_CODE ? t('modules.talk-together.mixLanguage') : item.label}
                  </option>
                ))}
              </Select>
              {recognitionLanguage === MIX_LANGUAGE_CODE && (
                <p className="mt-1.5 text-sm text-ink-soft">{t('modules.talk-together.mixHint')}</p>
              )}
            </div>
            <Button size="lg" onClick={startConversation} disabled={!speech.supportsLanguage(recognitionLanguage)}>
              <Play size={20} aria-hidden="true" />
              {t('modules.talk-together.start')}
            </Button>
            <p className="mt-3 text-sm text-ink-soft">{t('modules.talk-together.languageAfterStart')}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // -- ENDED phase -------------------------------------------------------------

  if (phase === 'ended') {
    return (
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader
            title={t('modules.talk-together.endedTitle')}
            description={`${formatDuration(speech.elapsed)} · ${speech.segments.length} ${t('modules.talk-together.segments')}`}
          />
          <CardContent>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void fetchSummary(null)} disabled={summaryLoading}>
                <Sparkles size={18} aria-hidden="true" />
                {t('modules.talk-together.finalSummary')}
              </Button>
              {renderTranslateAllButton()}
              <Button variant="secondary" onClick={exportTranscript}>
                <Download size={18} aria-hidden="true" />
                {t('modules.talk-together.export')}
              </Button>
              <Button variant="secondary" onClick={copyTranscript}>
                <Copy size={18} aria-hidden="true" />
                {t('modules.talk-together.copyTranscript')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setPhase('setup')
                  speech.resetSegments()
                  setSummary(null)
                  setAskAnswer(null)
                  setAutoTranslateEnabled(false)
                  setTranslations({})
                  setVisibleTranslations(new Set())
                  setTranslationErrors(new Set())
                  setTranslationProgress(null)
                }}
              >
                {t('modules.talk-together.newConversation')}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title={t('modules.talk-together.transcriptReview')} />
          <CardContent>
            <div className="max-h-96 overflow-y-auto flex flex-col gap-2">
              {speech.segments.length === 0 ? <EmptyState title={t('modules.talk-together.captionsEmpty')} /> : speech.segments.map(renderSegment)}
            </div>
          </CardContent>
        </Card>

        {summaryLoading && <p className="text-sm text-ink-soft" aria-live="polite">{t('modules.talk-together.summaryGenerating')}</p>}
        {summary && <SummaryPanel summary={summary} labels={summaryLabels(t)} />}
        {summaryError && <Alert tone="error">{summaryError}</Alert>}
      </div>
    )
  }

  // -- LIVE phase ----------------------------------------------------------------

  const statusPill = speech.status === 'listening' ? 'on' : speech.status === 'denied' || speech.status === 'error' || speech.status === 'unsupported' ? 'error' : 'off'

  return (
    <div className="flex flex-col gap-6">
      {/* Controls header */}
      <Card className="sticky top-16 z-10">
        <CardHeader
          title={t('modules.talk-together.liveTitle')}
          icon={<MessageSquare size={20} aria-hidden="true" className="text-purple-deep" />}
          actions={
            <div className="flex flex-col items-end gap-2">
              <StatusPill state={statusPill as 'on' | 'off' | 'error'} pulse={speech.status === 'listening'}>
                {t(`modules.talk-together.status.${speech.status}`)}
              </StatusPill>
              <span className="text-sm text-ink-soft">{formatDuration(speech.elapsed)}</span>
            </div>
          }
        />
        <CardContent className="!py-3">
          {/* Language selection — available once the conversation starts */}
          <div className="mb-3 max-w-sm">
            <Select
              label={t('modules.talk-together.recognitionLanguage')}
              value={recognitionLanguage}
              onChange={(event) => changeRecognitionLanguage(event.target.value)}
            >
              {LANGUAGE_CHOICES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.code === MIX_LANGUAGE_CODE ? t('modules.talk-together.mixLanguage') : item.label}
                </option>
              ))}
            </Select>
            {recognitionLanguage === MIX_LANGUAGE_CODE && (
              <p className="mt-1.5 text-sm text-ink-soft">{t('modules.talk-together.mixHint')}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            {speech.status === 'listening' ? (
              <Button variant="secondary" onClick={speech.pause}>
                <Pause size={18} aria-hidden="true" />
                {t('modules.talk-together.pause')}
              </Button>
            ) : (
              <Button
                onClick={speech.status === 'paused' ? speech.resume : () => void speech.start(recognitionLanguage)}
                disabled={speech.status === 'starting'}
              >
                <Play size={18} aria-hidden="true" />
                {speech.status === 'paused' ? t('modules.talk-together.resume') : t('modules.talk-together.start')}
              </Button>
            )}
            <Button variant="danger" onClick={endConversation}>
              <Square size={18} aria-hidden="true" />
              {t('modules.talk-together.end')}
            </Button>
            {/* Catch Me Up */}
            <div className="relative">
              <Button onClick={() => setCatchUpOpen(!catchUpOpen)} disabled={summaryLoading || !aiEnabled}>
                <Sparkles size={18} aria-hidden="true" />
                {summaryLoading ? t('common.loading') : t('modules.talk-together.catchMeUp')}
              </Button>
              {catchUpOpen && aiEnabled && (
                <div className="absolute top-full mt-2 left-0 z-20 card-surface bg-white p-2 min-w-48">
                  {CATCH_UP_RANGES.map((range) => (
                    <button
                      key={range.key}
                      type="button"
                      className="block w-full text-left px-4 py-2.5 rounded-xl hover:bg-surface font-medium text-ink"
                      onClick={() => {
                        setCatchUpOpen(false)
                        void fetchSummary(range.minutes)
                      }}
                    >
                      {t(`modules.talk-together.catchMeUpOptions.${range.key}`)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {speech.status === 'error' && (
            <Alert tone="error" className="mt-3">
              {t('modules.talk-together.recognitionError')}
              {speech.lastError && <> <span className="font-mono">({speech.lastError})</span></>}
            </Alert>
          )}
          {speech.status === 'denied' && (
            <Alert tone="error" className="mt-3">{t('modules.talk-together.recognitionDenied')}</Alert>
          )}
          {speech.status === 'starting' && (
            <p className="mt-3 text-sm text-ink-soft">{t('modules.talk-together.status.starting')}</p>
          )}
          {!aiEnabled && <p className="mt-2 text-sm text-ink-soft">{t('modules.talk-together.aiUnavailable')}</p>}
        </CardContent>
      </Card>

      {/* Live transcript */}
      <Card>
        <CardContent className="relative">
          <div className="mb-3 flex justify-end">{renderTranslateAllButton()}</div>
          <div
            ref={transcriptRef}
            onScroll={onTranscriptScroll}
            className="h-[45vh] overflow-y-auto flex flex-col gap-2 pr-2"
            aria-live="polite"
            aria-label={t('modules.talk-together.liveTitle')}
          >
            {speech.segments.length === 0 && !speech.interim && <EmptyState title={t('modules.talk-together.captionsEmpty')} />}
            {speech.segments.map(renderSegment)}
            {speech.interim && (
              <div className="self-start max-w-[85%] rounded-2xl px-4 py-2.5 bg-surface/60 border border-dashed border-ink/15">
                <p className="text-lg leading-relaxed text-ink-soft italic">{speech.interim}…</p>
              </div>
            )}
          </div>
          {newCaptionIndicator && (
            <button
              type="button"
              onClick={() => {
                pinnedToBottom.current = true
                if (transcriptRef.current) transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight
                setNewCaptionIndicator(false)
              }}
              className="absolute bottom-6 right-8 z-10 inline-flex items-center gap-1.5 rounded-full bg-purple-deep text-white px-4 py-2 text-sm font-semibold shadow-lg"
            >
              <ArrowDown size={16} aria-hidden="true" />
              {t('modules.talk-together.newCaptions')}
            </button>
          )}
        </CardContent>
      </Card>

      {/* Participation */}
      <Card>
        <CardHeader title={t('modules.talk-together.typeResponse')} />
        <CardContent>
          <TextArea
            rows={2}
            value={responseDraft}
            onChange={(e) => {
              setResponseDraft(e.target.value)
              setSpeakError(false)
            }}
            placeholder={t('modules.talk-together.responsePlaceholder')}
            aria-label={t('modules.talk-together.typeResponse')}
            className="text-lg"
          />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button onClick={() => void speakResponse()} disabled={!responseDraft.trim() || speakPending}>
              <Volume2 size={18} aria-hidden="true" />
              {speakPending ? t('modules.talk-together.speaking') : t('modules.talk-together.speakAndSend')}
            </Button>
            <Button variant="secondary" onClick={sendResponse} disabled={!responseDraft.trim()}>
              <Hand size={18} aria-hidden="true" />
              {t('modules.talk-together.addToTranscript')}
            </Button>
          </div>
          {speakError && <p role="alert" className="mt-3 text-sm text-red-700">{t('errors.ttsFailed')}</p>}
        </CardContent>
      </Card>

      {/* Ask About This Conversation */}
      <Card>
        <CardHeader title={t('modules.talk-together.ask')} description={t('modules.talk-together.askHint')} />
        <CardContent>
          <div className="flex flex-wrap gap-2 mb-3">
            {suggestedQuestions.map(({ text, intent }) => (
              <Button
                key={text}
                variant="secondary"
                size="sm"
                onClick={() => void askQuestion(text, intent)}
                disabled={askLoading || !aiEnabled || speech.segments.length === 0}
              >
                {text}
              </Button>
            ))}
          </div>
          <div className="flex items-stretch gap-2">
            <TextInput
              value={askDraft}
              onChange={(e) => setAskDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void askQuestion()
              }}
              placeholder={t('modules.talk-together.askPlaceholder')}
              aria-label={t('modules.talk-together.ask')}
              disabled={!aiEnabled}
            />
            <Button onClick={() => void askQuestion()} disabled={!askDraft.trim() || askLoading || !aiEnabled}>
              <Sparkles size={18} aria-hidden="true" />
              {t('modules.talk-together.askButton')}
            </Button>
          </div>
          {!aiEnabled && <p className="mt-3 text-sm text-ink-soft">{t('modules.talk-together.aiUnavailable')}</p>}
          {askLoading && <p className="mt-3 text-sm text-ink-soft">{t('common.loading')}</p>}
          {askAnswer && (
            <div className="mt-4 rounded-2xl bg-lavender-soft/40 border border-lavender-soft p-4">
              <p className="text-lg text-ink leading-relaxed">{askAnswer.answer}</p>
              {askAnswer.supporting_excerpts.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {askAnswer.supporting_excerpts.map((ex, i) => (
                    <p key={i} className="text-sm text-ink-soft border-l-2 border-purple-deep pl-3">
                      “{ex.excerpt}”
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Catch Me Up result */}
      {summary && <SummaryPanel summary={summary} labels={summaryLabels(t)} />}
      {summaryError && <Alert tone="error">{summaryError}</Alert>}

      <p className="text-sm text-ink-soft">{t('modules.talk-together.privacyNote')}</p>
    </div>
  )
}

function summaryLabels(t: (key: string) => string) {
  return {
    insufficient: t('modules.talk-together.summary.insufficient'),
    topic: t('modules.talk-together.summary.topic'),
    keyPoints: t('modules.talk-together.summary.keyPoints'),
    decisions: t('modules.talk-together.summary.decisions'),
    proposedPlans: t('modules.talk-together.summary.proposedPlans'),
    dates: t('modules.talk-together.summary.dates'),
    questionsForYou: t('modules.talk-together.summary.questionsForYou'),
    actionItems: t('modules.talk-together.summary.actionItems'),
    unresolved: t('modules.talk-together.summary.unresolved'),
  }
}

function SummaryPanel({ summary, labels }: { summary: SummaryPayload; labels: ReturnType<typeof summaryLabels> }) {
  if (summary.insufficient) {
    return (
      <Card>
        <CardContent>
          <p className="text-ink-soft">{labels.insufficient}</p>
        </CardContent>
      </Card>
    )
  }
  const sections: Array<[string, string[] | undefined | null]> = [
    [labels.keyPoints, summary.key_points],
    [labels.decisions, summary.decisions],
    [labels.proposedPlans, summary.proposed_plans],
    [labels.dates, summary.important_dates],
    [labels.questionsForYou, summary.questions_for_user],
    [labels.actionItems, summary.action_items],
    [labels.unresolved, summary.unresolved_questions],
  ]
  return (
    <Card className="bg-lavender-soft/20">
      <CardHeader title={labels.topic} description={summary.overview ?? undefined} icon={<Sparkles size={20} aria-hidden="true" className="text-purple-deep" />} />
      <CardContent>
        <div className="grid gap-4 sm:grid-cols-2">
          {sections
            .filter(([, items]) => items && items.length > 0)
            .map(([label, items]) => (
              <div key={label}>
                <p className="font-bold text-ink mb-1.5">{label}</p>
                <ul className="space-y-1">
                  {items!.map((item, i) => (
                    <li key={i} className="text-ink-soft flex gap-2">
                      <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 rounded-full bg-purple-deep shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      </CardContent>
    </Card>
  )
}
