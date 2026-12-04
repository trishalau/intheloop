import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  Copy,
  Download,
  Hand,
  MessageSquare,
  Pause,
  Play,
  Sparkles,
  Square,
  Users,
  Volume2,
} from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { RECOGNITION_LANGUAGES } from '@/services/speechRecognitionService'
import textToSpeechService from '@/services/textToSpeechService'
import activityService from '@/services/activityService'
import storageService from '@/services/storageService'
import { api } from '@/services/api'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Select } from '@/components/ui/Select'
import { TextInput, TextArea, Field } from '@/components/ui/Input'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { findHighlights, isQuestion, renderHighlighted } from '@/utils/highlighting'
import { formatDuration, formatTimestamp, cn } from '@/utils/helpers'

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

const CONVERSATION_TYPES = ['family', 'casual', 'meeting', 'classroom', 'other'] as const
const CATCH_UP_RANGES = [
  { key: '1', minutes: 1 },
  { key: '5', minutes: 5 },
  { key: '10', minutes: 10 },
  { key: 'all', minutes: null },
] as const

const SETTINGS_KEY = 'talk-together:settings'

interface TtSettings {
  title: string
  keywords: string
  type: string
}

export default function TalkTogether() {
  const { t, language } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('talk-together')
  const speech = useSpeechRecognition()
  const [phase, setPhase] = useState<Phase>('setup')
  const [ttSettings, setTtSettings] = useState<TtSettings>(() => ({
    title: '',
    keywords: '',
    type: 'family',
    ...storageService.get<Partial<TtSettings>>(SETTINGS_KEY, {}),
  }))
  const [responseDraft, setResponseDraft] = useState('')
  const [summary, setSummary] = useState<SummaryPayload | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [askDraft, setAskDraft] = useState('')
  const [askAnswer, setAskAnswer] = useState<AskAnswer | null>(null)
  const [askLoading, setAskLoading] = useState(false)
  const [aiEnabled, setAiEnabled] = useState(false)
  const [newCaptionIndicator, setNewCaptionIndicator] = useState(false)
  const [catchUpOpen, setCatchUpOpen] = useState(false)

  const transcriptRef = useRef<HTMLDivElement | null>(null)
  const pinnedToBottom = useRef(true)

  const keywords = useMemo(
    () =>
      ttSettings.keywords
        .split(/[,，]/)
        .map((k) => k.trim())
        .filter(Boolean),
    [ttSettings.keywords],
  )

  useEffect(() => {
    storageService.set(SETTINGS_KEY, ttSettings)
  }, [ttSettings])

  // Check AI availability once per session phase.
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
    void speech.start(settings.speechLanguage)
  }

  const endConversation = () => {
    speech.stop()
    setPhase('ended')
    activityService.record({
      moduleId: 'talk-together',
      activityType: 'conversation-session',
      title: ttSettings.title || 'Conversation ended',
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

  const speakResponse = () => {
    const text = responseDraft.trim()
    if (!text) return
    // Pause recognition while speaking so our own TTS output is not
    // recognised back into the transcript (echo-loop prevention).
    const wasListening = speech.status === 'listening'
    if (wasListening) speech.pause()
    void textToSpeechService
      .speak(text, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
      .finally(() => {
        if (wasListening) speech.resume()
      })
    speech.addTypedSegment(text, 'you')
    setResponseDraft('')
  }

  const exportTranscript = () => {
    const lines = speech.segments.map((s) => {
      const ts = new Date(s.timestamp).toLocaleTimeString()
      const speaker = s.speaker ? `${s.speaker}: ` : ''
      return `[${ts}] ${speaker}${s.text}`
    })
    const header = ttSettings.title ? `# ${ttSettings.title}\n\n` : ''
    const blob = new Blob([header + lines.join('\n')], { type: 'text/plain' })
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

  const fetchSummary = async (minutes: number | null) => {
    setSummaryLoading(true)
    setSummaryError(null)
    setAskAnswer(null)
    try {
      const sinceMs = minutes === null ? undefined : Math.max(0, (speech.elapsed - minutes * 60) * 1000)
      const result = await api.post<{ summary: SummaryPayload }>('/api/conversations/catch-up', {
        segments: speech.segments.filter((s) => s.isFinal),
        sinceMs,
        outputLanguage: settings.language,
      })
      setSummary(result.summary)
    } catch (err) {
      const status = (err as { status?: number }).status
      setSummaryError(status === 503 ? t('modules.talk-together.aiUnavailable') : t('modules.talk-together.aiRequestFailed'))
    } finally {
      setSummaryLoading(false)
    }
  }

  const askQuestion = async (question?: string) => {
    const q = (question ?? askDraft).trim()
    if (!q) return
    setAskLoading(true)
    setSummaryError(null)
    setSummary(null)
    setAskDraft('')
    try {
      const result = await api.post<{ answer: AskAnswer }>('/api/conversations/ask', {
        segments: speech.segments.filter((s) => s.isFinal),
        question: q,
        outputLanguage: settings.language,
      })
      setAskAnswer(result.answer)
    } catch (err) {
      const status = (err as { status?: number }).status
      setSummaryError(status === 503 ? t('modules.talk-together.aiUnavailable') : t('modules.talk-together.aiRequestFailed'))
    } finally {
      setAskLoading(false)
    }
  }

  const suggestedQuestions = [
    t('modules.talk-together.suggestedQuestions.missed'),
    t('modules.talk-together.suggestedQuestions.decided'),
    t('modules.talk-together.suggestedQuestions.forMe'),
    t('modules.talk-together.suggestedQuestions.dates'),
    t('modules.talk-together.suggestedQuestions.everything'),
  ]

  const renderSegment = (segment: (typeof speech.segments)[number]) => {
    const isUser = segment.source === 'typed'
    const isQ = isQuestion(segment.text)
    const highlights = findHighlights(segment.text, keywords, false)
    const parts = renderHighlighted(segment.text, highlights)
    const highlightClass = (kind?: string) =>
      kind === 'keyword'
        ? 'bg-yellow-soft font-semibold rounded px-0.5'
        : 'bg-mint-soft rounded px-0.5'
    return (
      <div
        key={segment.id}
        className={cn(
          'max-w-[85%] rounded-2xl px-4 py-2.5',
          isUser ? 'self-end bg-purple-deep text-white' : 'self-start bg-surface border border-ink/10',
        )}
      >
        <p className={cn('text-lg leading-relaxed', isUser ? 'text-white' : 'text-ink')}>
          {parts.map((part, i) => (
            <span key={i} className={part.kind && !isUser ? highlightClass(part.kind) : undefined}>
              {part.text}
            </span>
          ))}
        </p>
        <p className={cn('mt-1 text-xs', isUser ? 'text-white/70' : 'text-ink-soft')}>
          {isUser ? t('modules.talk-together.you') : formatTimestamp(segment.timestamp, language)}
          {isQ && !isUser && <span className="ml-2">· {t('modules.talk-together.possibleQuestion')}</span>}
        </p>
      </div>
    )
  }

  // -- SETUP phase -----------------------------------------------------------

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

        {!speech.supported && <Alert tone="warning">{t('modules.talk-together.recognitionUnsupported')}</Alert>}

        <Card>
          <CardHeader title={t('modules.talk-together.setupTitle')} icon={<Users size={20} aria-hidden="true" className="text-purple-deep" />} />
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('modules.talk-together.title')} htmlFor="tt-title">
                <TextInput
                  id="tt-title"
                  placeholder={t('modules.talk-together.titlePlaceholder')}
                  value={ttSettings.title}
                  onChange={(e) => setTtSettings((s) => ({ ...s, title: e.target.value }))}
                  aria-label={t('modules.talk-together.title')}
                />
              </Field>
              <Select
                label={t('modules.talk-together.type')}
                value={ttSettings.type}
                onChange={(e) => setTtSettings((s) => ({ ...s, type: e.target.value }))}
              >
                {CONVERSATION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`modules.talk-together.types.${type}`)}
                  </option>
                ))}
              </Select>
              <div>
                <span className="mb-1.5 block text-sm font-semibold text-ink">{t('modules.talk-together.recognitionLanguage')}</span>
                <p className="rounded-xl bg-surface px-4 py-2.5 text-ink">
                  {RECOGNITION_LANGUAGES.find((l) => l.code === settings.speechLanguage)?.label ?? settings.speechLanguage}
                  <span className="ml-2 text-sm text-ink-soft">({t('settings.speechLanguage')})</span>
                </p>
              </div>
              <Field label={t('modules.talk-together.keywords')} htmlFor="tt-keywords" hint={t('modules.talk-together.keywordsHint')}>
                <TextInput
                  id="tt-keywords"
                  placeholder={t('modules.talk-together.keywordsPlaceholder')}
                  value={ttSettings.keywords}
                  onChange={(e) => setTtSettings((s) => ({ ...s, keywords: e.target.value }))}
                  aria-label={t('modules.talk-together.keywords')}
                />
              </Field>
            </div>
            <div className="mt-5">
              <Button size="lg" onClick={startConversation} disabled={!speech.supported}>
                <Play size={20} aria-hidden="true" />
                {t('modules.talk-together.start')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // -- ENDED phase -----------------------------------------------------------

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

        {summary && <SummaryPanel summary={summary} labels={summaryLabels(t)} />}
        {summaryError && <Alert tone="error">{summaryError}</Alert>}
      </div>
    )
  }

  // -- LIVE phase -------------------------------------------------------------

  const statusPill = speech.status === 'listening' ? 'on' : speech.status === 'denied' || speech.status === 'error' || speech.status === 'unsupported' ? 'error' : 'off'

  return (
    <div className="flex flex-col gap-6">
      {/* Controls header */}
      <Card className="sticky top-16 z-10">
        <CardHeader
          title={ttSettings.title || t('modules.talk-together.liveTitle')}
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
          <div className="flex flex-wrap gap-3">
            {speech.status === 'listening' ? (
              <Button variant="secondary" onClick={speech.pause}>
                <Pause size={18} aria-hidden="true" />
                {t('modules.talk-together.pause')}
              </Button>
            ) : (
              <Button onClick={speech.status === 'paused' ? speech.resume : () => void speech.start(settings.speechLanguage)}>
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
          {!aiEnabled && <p className="mt-2 text-sm text-ink-soft">{t('modules.talk-together.aiUnavailable')}</p>}
        </CardContent>
      </Card>

      {/* Live transcript */}
      <Card>
        <CardContent className="relative">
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
            onChange={(e) => setResponseDraft(e.target.value)}
            placeholder={t('modules.talk-together.responsePlaceholder')}
            aria-label={t('modules.talk-together.typeResponse')}
            className="text-lg"
          />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button onClick={speakResponse} disabled={!responseDraft.trim()}>
              <Volume2 size={18} aria-hidden="true" />
              {t('modules.talk-together.speakAndSend')}
            </Button>
            <Button variant="secondary" onClick={sendResponse} disabled={!responseDraft.trim()}>
              <Hand size={18} aria-hidden="true" />
              {t('modules.talk-together.addToTranscript')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Ask About This Conversation */}
      <Card>
        <CardHeader title={t('modules.talk-together.ask')} description={t('modules.talk-together.askHint')} />
        <CardContent>
          <div className="flex flex-wrap gap-2 mb-3">
            {suggestedQuestions.map((q) => (
              <Button
                key={q}
                variant="secondary"
                size="sm"
                onClick={() => void askQuestion(q)}
                disabled={askLoading || !aiEnabled || speech.segments.length === 0}
              >
                {q}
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
