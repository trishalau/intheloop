import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, Check, ListChecks, Maximize2, Minimize2, Pause, Play, Plus, Square, Volume2, X } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { useActivity } from '@/hooks/useActivity'
import textToSpeechService from '@/services/textToSpeechService'
import storageService from '@/services/storageService'
import { api } from '@/services/api'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Field, TextArea, TextInput } from '@/components/ui/Input'
import { EmptyState, Alert } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { cn, copyToClipboard, formatDuration, formatTimestamp } from '@/utils/helpers'

const TYPE_KEYS = ['clinic', 'banking', 'government', 'customer-service', 'education', 'workplace'] as const
const STAGE_KEYS = ['before', 'during', 'after'] as const

const NOTES_KEY = 'clear-visit:notes'
const QUESTIONS_KEY = 'clear-visit:questions'
const CHECKLIST_KEY = 'clear-visit:checklist'
const APPOINTMENT_KEY = 'clear-visit:appointment'

interface SavedAppointmentDetails {
  appointmentType: (typeof TYPE_KEYS)[number]
  title: string
  location: string
  date: string
  time: string
}

function escapeCalendarText(value: string): string {
  return value.replaceAll('\\', '\\\\').replace(/\r?\n/g, '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;')
}

function formatCalendarDate(date: Date): string {
  return [
    date.getFullYear().toString().padStart(4, '0'),
    (date.getMonth() + 1).toString().padStart(2, '0'),
    date.getDate().toString().padStart(2, '0'),
  ].join('') + `T${date.getHours().toString().padStart(2, '0')}${date.getMinutes().toString().padStart(2, '0')}00`
}

function formatUtcCalendarDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

/** Preset questions by appointment type (from the spec). */
const PRESET_QUESTIONS: Record<string, string[]> = {
  clinic: [
    'Could you explain that again?',
    'Could you write down the instructions?',
    'When is my next appointment?',
    'Is there anything I need to prepare?',
  ],
  banking: ['What documents do I need?', 'Are there any additional charges?', 'Could you explain the next step?'],
  government: ['Which counter should I visit?', 'What documents are required?', 'When will my application be processed?'],
  'customer-service': ['Could you explain that again?', 'Could you write down the reference number?', 'What are my options?'],
  education: ['Could you explain that again?', 'What is the deadline?', 'Could you send me the details in writing?'],
  workplace: ['Could you explain that again?', 'What is expected of me?', 'Could you write down the key points?'],
}

const DOC_CHECKLIST = ['ic', 'appointment-letter', 'insurance-card', 'pen-and-paper', 'other-docs'] as const

interface AppointmentSummary {
  insufficient?: boolean
  overview?: string | null
  key_information?: string[]
  agreed_actions?: string[]
  documents_required?: string[]
  follow_up_dates?: string[]
  unresolved_questions?: string[]
}

export default function ClearVisit() {
  const { t, language } = useI18n()
  const { settings } = useSettings()
  const { record } = useActivity()
  const mod = getModule('clear-visit')
  const speech = useSpeechRecognition()
  const [stage, setStage] = useState<(typeof STAGE_KEYS)[number]>('before')
  const [savedAppointment, setSavedAppointment] = useState<SavedAppointmentDetails | null>(() =>
    storageService.get<SavedAppointmentDetails | null>(APPOINTMENT_KEY, null),
  )
  const [appointmentType, setAppointmentType] = useState<(typeof TYPE_KEYS)[number]>(() => savedAppointment?.appointmentType ?? 'clinic')
  const [title, setTitle] = useState(() => savedAppointment?.title ?? '')
  const [location, setLocation] = useState(() => savedAppointment?.location ?? '')
  const [appointmentDate, setAppointmentDate] = useState(() => savedAppointment?.date ?? '')
  const [appointmentTime, setAppointmentTime] = useState(() => savedAppointment?.time ?? '')
  const [appointmentSaveState, setAppointmentSaveState] = useState<'saved' | 'error' | null>(() => savedAppointment ? 'saved' : null)
  const [calendarExportState, setCalendarExportState] = useState<'ready' | 'error' | null>(null)
  const [notes, setNotes] = useState(() => storageService.get<string>(NOTES_KEY, ''))
  const [questions, setQuestions] = useState<{ text: string; asked: boolean }[]>(() =>
    storageService.get<{ text: string; asked: boolean }[]>(QUESTIONS_KEY, []),
  )
  const [questionDraft, setQuestionDraft] = useState('')
  const [checklist, setChecklist] = useState<Record<string, boolean>>(() => storageService.get<Record<string, boolean>>(CHECKLIST_KEY, {}))
  const [typedResponse, setTypedResponse] = useState('')
  const [importantNotes] = useState('')
  const [fullscreenCard, setFullscreenCard] = useState(false)
  const [summary, setSummary] = useState<AppointmentSummary | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryError, setSummaryError] = useState<string | null>(null)

  const transcriptRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    storageService.set(NOTES_KEY, notes)
  }, [notes])
  useEffect(() => {
    storageService.set(QUESTIONS_KEY, questions)
  }, [questions])
  useEffect(() => {
    storageService.set(CHECKLIST_KEY, checklist)
  }, [checklist])

  useEffect(() => {
    if (transcriptRef.current) transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight
  }, [speech.segments, speech.interim])

  const addQuestion = () => {
    const q = questionDraft.trim()
    if (!q) return
    setQuestions((prev) => [...prev, { text: q, asked: false }])
    setQuestionDraft('')
    record({
      moduleId: 'clear-visit',
      activityType: 'question-added',
      title: 'Added an appointment question',
      description: q.length > 80 ? `${q.slice(0, 80)}…` : q,
    })
  }

  const toggleQuestion = (index: number) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, asked: !q.asked } : q)))
  }

  const speakQuestion = (text: string) => {
    void textToSpeechService
      .speak(text, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
  }

  const speakResponse = () => {
    if (!typedResponse.trim()) return
    const wasListening = speech.status === 'listening'
    if (wasListening) speech.pause()
    void textToSpeechService
      .speak(typedResponse, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
      .finally(() => {
        if (wasListening) speech.resume()
      })
    speech.addTypedSegment(typedResponse.trim(), 'you')
    setTypedResponse('')
  }

  const saveAppointmentDetails = (): boolean => {
    const details: SavedAppointmentDetails = { appointmentType, title, location, date: appointmentDate, time: appointmentTime }
    if (!storageService.set(APPOINTMENT_KEY, details)) {
      setAppointmentSaveState('error')
      return false
    }
    setSavedAppointment(details)
    setAppointmentSaveState('saved')
    return true
  }

  const addAppointmentToCalendar = () => {
    setCalendarExportState(null)
    if (!appointmentDate || !appointmentTime) return
    const start = new Date(`${appointmentDate}T${appointmentTime}:00`)
    if (Number.isNaN(start.getTime())) {
      setCalendarExportState('error')
      return
    }
    const end = new Date(start.getTime() + 60 * 60 * 1000)
    const eventTitle = title.trim() || t(`modules.clear-visit.types.${appointmentType}`)
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//InTheLoop//ClearVisit//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:clearvisit-${Date.now()}@intheloop`,
      `DTSTAMP:${formatUtcCalendarDate(new Date())}`,
      `DTSTART:${formatCalendarDate(start)}`,
      `DTEND:${formatCalendarDate(end)}`,
      `SUMMARY:${escapeCalendarText(eventTitle)}`,
      ...(location.trim() ? [`LOCATION:${escapeCalendarText(location.trim())}`] : []),
      `DESCRIPTION:${escapeCalendarText(t('modules.clear-visit.calendarEventDescription'))}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ]
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
    const anchor = document.createElement('a')
    let url: string | null = null
    try {
      url = URL.createObjectURL(blob)
      anchor.href = url
      anchor.download = `clearvisit-${appointmentDate}.ics`
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      setCalendarExportState('ready')
    } catch {
      setCalendarExportState('error')
    } finally {
      anchor.remove()
      if (url) {
        const objectUrl = url
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
      }
    }
  }

  const generateSummary = async () => {
    setSummaryLoading(true)
    setSummaryError(null)
    try {
      const result = await api.post<{ summary: AppointmentSummary }>('/api/appointments/summarise', {
        appointment_type: appointmentType,
        segments: speech.segments.filter((s) => s.isFinal),
        important_notes: importantNotes.trim() || undefined,
        questions: questions.map((q) => q.text),
        outputLanguage: settings.language,
      }, undefined, 35_000)
      setSummary(result.summary)
      record({
        moduleId: 'clear-visit',
        activityType: 'appointment-summary',
        title: title || 'Appointment summary generated',
        description: `${speech.segments.length} transcript segments summarised.`,
      })
    } catch (err) {
      const status = (err as { status?: number }).status
      setSummaryError(status === 503 ? t('modules.talk-together.aiUnavailable') : t('modules.talk-together.aiRequestFailed'))
    } finally {
      setSummaryLoading(false)
    }
  }

  const endListening = () => {
    speech.stop()
    // The live transcript is already available locally. Start the optional
    // appointment summary separately so it never delays or replaces captions.
    if (speech.segments.some((segment) => segment.isFinal)) void generateSummary()
  }

  const exportNotes = () => {
    const lines = [
      title ? `# ${title}` : '# Appointment',
      `Type: ${t(`modules.clear-visit.types.${appointmentType}`)}`,
      location ? `Location: ${location}` : '',
      '',
      '## Questions',
      ...questions.map((q) => `${q.asked ? '[x]' : '[ ]'} ${q.text}`),
      '',
      importantNotes ? `## Notes\n${importantNotes}` : '',
      '',
      '## Transcript',
      ...speech.segments.map((s) => `[${formatTimestamp(s.timestamp, language)}] ${s.text}`),
      '',
      summary ? '## Summary' : '',
      ...(summary?.overview ? [summary.overview] : []),
      ...(summary?.key_information ?? []).map((k) => `- ${k}`),
      ...(summary?.follow_up_dates ?? []).map((d) => `Follow-up: ${d}`),
    ].filter(Boolean)
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `intheloop-appointment-${new Date().toISOString().slice(0, 10)}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Full-screen communication preference card
  if (fullscreenCard) {
    return (
      <div className="fixed inset-0 z-50 bg-white flex flex-col items-center justify-center p-8" role="dialog" aria-label={t('modules.clear-visit.prefCard')}>
        <p className="max-w-4xl text-center text-3xl sm:text-5xl font-bold leading-tight text-ink px-4">
          {t('modules.clear-visit.prefCardText')}
        </p>
        <Button className="mt-10" variant="secondary" size="lg" onClick={() => setFullscreenCard(false)}>
          <Minimize2 size={20} aria-hidden="true" />
          {t('modules.speak-for-me.exitFullscreen')}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.clear-visit.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.clear-visit.description')}</p>
        </div>
      </div>

      {appointmentType === 'clinic' && <Alert tone="info">{t('modules.clear-visit.medicalDisclaimer')}</Alert>}

      {/* Stage tabs */}
      <div role="tablist" aria-label={t('modules.clear-visit.name')} className="grid grid-cols-3 gap-2.5">
        {STAGE_KEYS.map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={stage === key}
            onClick={() => setStage(key)}
            className={cn(
              'rounded-2xl px-3 py-3.5 font-bold tap-target transition-colors border-2 text-sm sm:text-base',
              stage === key ? 'bg-mint-soft border-purple-deep text-ink' : 'bg-surface border-transparent text-ink-soft hover:text-ink',
            )}
          >
            {t(`modules.clear-visit.${key}`)}
          </button>
        ))}
      </div>

      {/* -- BEFORE -- */}
      {stage === 'before' && (
        <>
          <Card>
            <CardHeader title={t('modules.clear-visit.appointmentDetails')} icon={<CalendarCheck size={20} aria-hidden="true" className="text-purple-deep" />} />
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  id="cv-type"
                  label={t('modules.clear-visit.appointmentType')}
                  value={appointmentType}
                  onChange={(e) => {
                    setAppointmentType(e.target.value as (typeof TYPE_KEYS)[number])
                    setAppointmentSaveState(null)
                  }}
                >
                  {TYPE_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {t(`modules.clear-visit.types.${key}`)}
                    </option>
                  ))}
                </Select>
                <TextInput
                  placeholder={t('modules.clear-visit.titlePlaceholder')}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value)
                    setAppointmentSaveState(null)
                  }}
                  aria-label={t('modules.clear-visit.title')}
                  id="cv-title"
                />
                <TextInput
                  placeholder={t('modules.clear-visit.locationPlaceholder')}
                  value={location}
                  onChange={(e) => {
                    setLocation(e.target.value)
                    setAppointmentSaveState(null)
                  }}
                  aria-label={t('modules.clear-visit.location')}
                  id="cv-location"
                />
                <Field label={t('modules.clear-visit.appointmentDate')} htmlFor="cv-date">
                  <TextInput
                    id="cv-date"
                    type="date"
                    value={appointmentDate}
                    onChange={(e) => {
                      setAppointmentDate(e.target.value)
                      setAppointmentSaveState(null)
                    }}
                  />
                </Field>
                <Field label={t('modules.clear-visit.appointmentTime')} htmlFor="cv-time">
                  <TextInput
                    id="cv-time"
                    type="time"
                    value={appointmentTime}
                    onChange={(e) => {
                      setAppointmentTime(e.target.value)
                      setAppointmentSaveState(null)
                    }}
                  />
                </Field>
              </div>
              <div className="mt-4">
                <TextArea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('modules.clear-visit.notesPlaceholder')}
                  aria-label={t('modules.clear-visit.notes')}
                />
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button onClick={saveAppointmentDetails}>
                  <Check size={18} aria-hidden="true" />
                  {t(appointmentSaveState === 'saved' ? 'modules.clear-visit.saveAppointmentChanges' : 'modules.clear-visit.saveAppointment')}
                </Button>
                <Button variant="secondary" onClick={addAppointmentToCalendar} disabled={!appointmentDate || !appointmentTime}>
                  <CalendarCheck size={18} aria-hidden="true" />
                  {t('modules.clear-visit.addToCalendar')}
                </Button>
              </div>
              <p className="mt-2 text-sm text-ink-soft">{t('modules.clear-visit.calendarHelp')}</p>
              {calendarExportState && (
                <p className={cn('mt-2 text-sm', calendarExportState === 'ready' ? 'text-green-700' : 'text-red-700')} role="status" aria-live="polite">
                  {t(calendarExportState === 'ready' ? 'modules.clear-visit.calendarExportReady' : 'modules.clear-visit.calendarExportFailed')}
                </p>
              )}
              {appointmentSaveState && (
                <p className={cn('mt-2 text-sm', appointmentSaveState === 'saved' ? 'text-green-700' : 'text-red-700')} role="status" aria-live="polite">
                  {t(appointmentSaveState === 'saved' ? 'modules.clear-visit.appointmentSaved' : 'modules.clear-visit.appointmentSaveFailed')}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader title={t('modules.clear-visit.questions')} icon={<ListChecks size={20} aria-hidden="true" className="text-purple-deep" />} />
            <CardContent>
              {/* Preset questions */}
              <p className="text-sm font-bold text-ink mb-2">{t('modules.clear-visit.presetQuestions')}</p>
              <div className="flex flex-wrap gap-2 mb-4">
                {(PRESET_QUESTIONS[appointmentType] ?? []).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestions((prev) => (prev.some((x) => x.text === q) ? prev : [...prev, { text: q, asked: false }]))}
                    className="rounded-xl bg-surface border border-ink/10 px-3.5 py-2 text-sm font-medium text-ink hover:bg-mint-soft/50 transition-colors"
                  >
                    <Plus size={14} className="inline mr-1.5" aria-hidden="true" />
                    {q}
                  </button>
                ))}
              </div>

              {questions.length > 0 && (
                <ul className="space-y-2 mb-4">
                  {questions.map((q, i) => (
                    <li key={`${q.text}-${i}`} className="flex items-center gap-3 rounded-xl border border-ink/10 bg-surface/50 px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleQuestion(i)}
                        aria-pressed={q.asked}
                        className={cn(
                          'grid place-items-center w-9 h-9 rounded-lg shrink-0 transition-colors',
                          q.asked ? 'bg-[#2E7D5B] text-white' : 'bg-white border-2 border-ink/20 text-transparent',
                        )}
                        aria-label={`${t('modules.clear-visit.markAsked')}: ${q.text}`}
                      >
                        <Check size={18} aria-hidden="true" />
                      </button>
                      <span className={cn('flex-1 min-w-0 font-medium text-ink', q.asked && 'line-through text-ink-soft')}>{q.text}</span>
                      <Button size="sm" variant="ghost" onClick={() => speakQuestion(q.text)} aria-label={`${t('common.speak')}: ${q.text}`}>
                        <Volume2 size={16} aria-hidden="true" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setQuestions((prev) => prev.filter((_, j) => j !== i))} aria-label={`${t('common.delete')}: ${q.text}`}>
                        <X size={16} aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-stretch gap-2">
                <TextInput
                  value={questionDraft}
                  onChange={(e) => setQuestionDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addQuestion()
                  }}
                  placeholder={t('modules.clear-visit.questionsPlaceholder')}
                  aria-label={t('modules.clear-visit.questions')}
                  id="cv-new-question"
                />
                <Button onClick={addQuestion} disabled={!questionDraft.trim()} aria-label={t('modules.clear-visit.addQuestion')}>
                  <Plus size={18} aria-hidden="true" />
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader title={t('modules.clear-visit.checklist')} />
            <CardContent>
              <ul className="grid gap-2.5 sm:grid-cols-2">
                {DOC_CHECKLIST.map((key) => {
                  const checked = checklist[key] === true
                  return (
                    <li key={key}>
                      <label className="flex items-center gap-3 rounded-xl border border-ink/10 bg-surface/50 px-4 py-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setChecklist((prev) => ({ ...prev, [key]: !checked }))}
                          className="h-5 w-5 accent-[#7250A8]"
                        />
                        <span className="font-medium text-ink">{t(`modules.clear-visit.checklistItems.${key}`)}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </CardContent>
          </Card>
        </>
      )}

      {/* -- DURING -- */}
      {stage === 'during' && (
        <>
          {/* Communication preference card */}
          <Card className="bg-mint-soft/30">
            <CardContent className="flex items-start gap-4">
              <div className="flex-1">
                <p className="text-lg font-bold text-ink">{t('modules.clear-visit.prefCard')}</p>
                <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.clear-visit.prefCardText')}</p>
              </div>
              <Button variant="secondary" onClick={() => setFullscreenCard(true)} aria-label={t('modules.speak-for-me.fullscreen')}>
                <Maximize2 size={18} aria-hidden="true" />
              </Button>
            </CardContent>
          </Card>

          {appointmentType === 'clinic' && <Alert tone="info">{t('modules.clear-visit.duringMedical')}</Alert>}

          {/* Live captions */}
          <Card>
            <CardHeader
              title={t('modules.clear-visit.captions')}
              actions={
                <div className="flex flex-col items-end gap-2">
                  <StatusPill state={speech.status === 'listening' ? 'on' : 'off'} pulse={speech.status === 'listening'}>
                    {speech.status === 'listening' ? t('modules.talk-together.status.listening') : t('modules.talk-together.status.idle')}
                  </StatusPill>
                  <span className="text-sm text-ink-soft">{formatDuration(speech.elapsed)}</span>
                </div>
              }
            />
            <CardContent>
              <div className="flex flex-wrap gap-3 mb-3">
                {speech.status === 'listening' ? (
                  <>
                    <Button variant="secondary" onClick={speech.pause}>
                      <Pause size={18} aria-hidden="true" />
                      {t('modules.talk-together.pause')}
                    </Button>
                    <Button variant="danger" onClick={endListening}>
                      <Square size={18} aria-hidden="true" />
                      {t('modules.talk-together.end')}
                    </Button>
                  </>
                ) : (
                  <Button onClick={() => void speech.start(settings.speechLanguage)} disabled={!speech.supported}>
                    <Play size={18} aria-hidden="true" />
                    {t('modules.talk-together.start')}
                  </Button>
                )}
              </div>
              {!speech.supported && <p className="text-sm text-ink-soft mb-3">{t('modules.talk-together.recognitionUnsupported')}</p>}
              {summaryLoading && <p className="mb-3 text-sm text-ink-soft" aria-live="polite">{t('modules.clear-visit.summaryGenerating')}</p>}
              {summaryError && <div className="mb-3"><Alert tone="error">{summaryError}</Alert></div>}
              <div
                ref={transcriptRef}
                className="h-[40vh] overflow-y-auto flex flex-col gap-2 pr-2"
                aria-live="polite"
                aria-label={t('modules.clear-visit.captions')}
              >
                {speech.segments.length === 0 && !speech.interim && <EmptyState title={t('modules.clear-visit.captionsEmpty')} />}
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
                        {isUser ? t('modules.talk-together.you') : formatTimestamp(segment.timestamp, language)}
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

          {/* Typed response + questions quick access */}
          <Card>
            <CardHeader title={t('modules.clear-visit.typedResponse')} />
            <CardContent>
              <TextArea
                rows={2}
                value={typedResponse}
                onChange={(e) => setTypedResponse(e.target.value)}
                placeholder={t('modules.clear-visit.typedResponsePlaceholder')}
                aria-label={t('modules.clear-visit.typedResponse')}
                className="text-lg"
              />
              <div className="mt-3 flex flex-wrap gap-3">
                <Button onClick={speakResponse} disabled={!typedResponse.trim()}>
                  <Volume2 size={18} aria-hidden="true" />
                  {t('modules.talk-together.speakAndSend')}
                </Button>
              </div>
              {questions.filter((q) => !q.asked).length > 0 && (
                <div className="mt-4">
                  <p className="text-sm font-bold text-ink mb-2">{t('modules.clear-visit.unaskedQuestions')}</p>
                  <div className="flex flex-wrap gap-2">
                    {questions
                      .filter((q) => !q.asked)
                      .map((q, i) => (
                        <Button key={i} size="sm" variant="secondary" onClick={() => speakQuestion(q.text)}>
                          {q.text}
                        </Button>
                      ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* -- AFTER -- */}
      {stage === 'after' && (
        <>
          <Card>
            <CardHeader title={t('modules.clear-visit.afterTitle')} description={`${speech.segments.length} ${t('modules.talk-together.segments')}`} />
            <CardContent>
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => void generateSummary()} disabled={summaryLoading || speech.segments.length === 0}>
                  {summaryLoading ? t('common.loading') : t('modules.clear-visit.generateSummary')}
                </Button>
                <Button variant="secondary" onClick={exportNotes}>
                  {t('modules.talk-together.export')}
                </Button>
                <Button
                  variant="secondary"
                  onClick={async () => {
                    await copyToClipboard(speech.segments.map((s) => s.text).join('\n'))
                  }}
                  disabled={speech.segments.length === 0}
                >
                  {t('modules.talk-together.copyTranscript')}
                </Button>
              </div>
              {summaryError && (
                <div className="mt-3">
                  <Alert tone="error">{summaryError}</Alert>
                </div>
              )}
            </CardContent>
          </Card>

          {summary && !summary.insufficient && (
            <Card className="bg-mint-soft/20">
              <CardHeader title={t('modules.clear-visit.summaryTitle')} description={summary.overview ?? undefined} />
              <CardContent>
                <div className="grid gap-4 sm:grid-cols-2">
                  {(
                    [
                      ['key_information', 'keyInformation'],
                      ['agreed_actions', 'agreedActions'],
                      ['documents_required', 'documentsRequired'],
                      ['follow_up_dates', 'followUpDates'],
                      ['unresolved_questions', 'unresolvedQuestions'],
                    ] as const
                  ).map(([key, labelKey]) => {
                    const items = summary[key as keyof AppointmentSummary] as string[] | undefined
                    if (!items || items.length === 0) return null
                    return (
                      <div key={key}>
                        <p className="font-bold text-ink mb-1.5">{t(`modules.clear-visit.summary.${labelKey}`)}</p>
                        <ul className="space-y-1">
                          {items.map((item, i) => (
                            <li key={i} className="text-ink-soft flex gap-2">
                              <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 rounded-full bg-purple-deep shrink-0" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })}
                </div>
                {appointmentType === 'clinic' && (
                  <div className="mt-4">
                    <Alert tone="info">{t('modules.clear-visit.confirmWithProfessional')}</Alert>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader title={t('modules.clear-visit.transcriptReview')} />
            <CardContent>
              <div className="max-h-96 overflow-y-auto flex flex-col gap-2">
                {speech.segments.length === 0 ? (
                  <EmptyState title={t('modules.clear-visit.captionsEmpty')}>{t('modules.clear-visit.duringFirst')}</EmptyState>
                ) : (
                  speech.segments.map((segment) => (
                    <div key={segment.id} className="rounded-2xl bg-surface border border-ink/10 px-4 py-2.5">
                      <p className="text-lg text-ink leading-relaxed">{segment.text}</p>
                      <p className="mt-1 text-xs text-ink-soft">
                        {segment.source === 'typed' ? t('modules.talk-together.you') : formatTimestamp(segment.timestamp, language)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          {/* Session data stays in memory only (medical privacy).
              The export button above provides the manual save path. */}
          <p className="text-sm text-ink-soft">{t('modules.clear-visit.sessionPrivacy')}</p>
        </>
      )}
    </div>
  )
}
