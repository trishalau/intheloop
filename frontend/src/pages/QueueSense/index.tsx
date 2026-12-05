import { useEffect, useRef, useState } from 'react'
import { BellRing, Clock, Mic, Play, Square, X } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { useActivity } from '@/hooks/useActivity'
import notificationService from '@/services/notificationService'
import { matchQueue, parseAnnouncement, isValidQueueInput, type ParsedAnnouncement } from '@/utils/queueMatching'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { StatusPill } from '@/components/shared/StatusPill'
import { TextInput, Field } from '@/components/ui/Input'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { cn, formatDuration, formatTimestamp, vibrate } from '@/utils/helpers'

interface AnnouncementRecord {
  id: string
  raw: string
  parsed: ParsedAnnouncement
  verdict: 'none' | 'possible' | 'confirmed'
  matchedId?: string
  timestamp: string
}

export default function QueueSense() {
  const { t, language } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('queue-sense')
  const speech = useSpeechRecognition()
  const { record } = useActivity()
  const [queueInput, setQueueInput] = useState('')
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([])
  const [matchAlert, setMatchAlert] = useState<AnnouncementRecord | null>(null)
  const validQueue = isValidQueueInput(queueInput)
  const monitoring = speech.status === 'listening'
  const notifiedRef = useRef<Set<string>>(new Set())

  // Process each finalised transcript segment as a potential announcement.
  useEffect(() => {
    if (speech.segments.length === 0) return
    const latest = speech.segments[speech.segments.length - 1]
    if (latest.source !== 'speech' || !latest.isFinal) return
    if (!validQueue || !monitoring) return

    const parsed = parseAnnouncement(latest.text)
    if (parsed.queueIds.length === 0 && parsed.counters.length === 0) return

    const { verdict, matchedId } = matchQueue(queueInput, parsed)
    const entry: AnnouncementRecord = {
      id: latest.id,
      raw: latest.text,
      parsed,
      verdict,
      matchedId,
      timestamp: latest.timestamp,
    }

    // Duplicate suppression: identical text within 10 s is skipped.
    setAnnouncements((prev) => {
      if (prev.some((a) => a.raw === entry.raw && Date.now() - new Date(a.timestamp).getTime() < 10_000)) {
        return prev
      }
      return [entry, ...prev].slice(0, 50)
    })

    if (verdict !== 'none' && !notifiedRef.current.has(entry.id)) {
      notifiedRef.current.add(entry.id)
      setMatchAlert(entry)
      vibrate([400, 150, 400, 150, 400])
      notificationService.notify({
        title: verdict === 'confirmed' ? t('modules.queue-sense.matchCalled') : t('modules.queue-sense.possibleMatch'),
        body: `${queueInput} · ${latest.text.slice(0, 80)}`,
        moduleId: 'queue-sense',
        tone: 'alert',
      })
      record({
        moduleId: 'queue-sense',
        activityType: 'queue-match',
        title: verdict === 'confirmed' ? 'Queue number called' : 'Possible queue match',
        description: `Queue ${queueInput}: ${latest.text.slice(0, 80)}`,
      })
    }
  }, [speech.segments]) // eslint-disable-line react-hooks/exhaustive-deps

  const startMonitoring = () => {
    if (!validQueue) return
    void speech.start(settings.speechLanguage)
  }

  const stopMonitoring = () => {
    speech.stop()
  }

  const latestAnnouncement = announcements[0]
  const latestQueue = latestAnnouncement?.parsed.queueIds[0]
  const latestCounter = latestAnnouncement?.parsed.counters[0]

  // Full-screen match alert
  if (matchAlert) {
    const confirmed = matchAlert.verdict === 'confirmed'
    return (
      <div className="fixed inset-0 z-50 bg-yellow-soft/95 flex flex-col items-center justify-center p-8" role="alert" aria-live="assertive">
        <BellRing size={48} className="text-[#8A6D1A]" aria-hidden="true" />
        <p className="mt-4 text-2xl font-extrabold text-ink text-center">
          {confirmed ? t('modules.queue-sense.matchCalled') : t('modules.queue-sense.possibleMatch')}
        </p>
        <p className="mt-2 text-6xl font-extrabold text-ink text-center my-4">{queueInput.toUpperCase()}</p>
        {matchAlert.parsed.counters[0] !== undefined && (
          <p className="text-xl text-ink font-semibold">
            {t('modules.queue-sense.counter')}: {matchAlert.parsed.counters[0]}
          </p>
        )}
        <p className="mt-3 max-w-xl text-center text-ink leading-relaxed">“{matchAlert.raw}”</p>
        <p className="mt-1 text-sm text-ink-soft">{formatTimestamp(matchAlert.timestamp, language)}</p>
        <p className="mt-4 text-sm text-ink-soft text-center max-w-md">{t('modules.queue-sense.checkDisplay')}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button size="lg" onClick={() => setMatchAlert(null)}>
            {t('modules.queue-sense.acknowledge')}
          </Button>
          {monitoring && (
            <Button
              size="lg"
              variant="secondary"
              onClick={() => {
                stopMonitoring()
                setMatchAlert(null)
              }}
            >
              {t('modules.queue-sense.stop')}
            </Button>
          )}
        </div>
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
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.queue-sense.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.queue-sense.description')}</p>
        </div>
      </div>

      <Alert tone="info">{t('modules.queue-sense.consent')}</Alert>

      {/* Setup + status */}
      <Card>
        <CardHeader
          title={t('modules.queue-sense.monitoringTitle')}
          actions={
            <div className="flex flex-col items-end gap-2">
              <StatusPill state={monitoring ? 'on' : speech.status === 'denied' || speech.status === 'unsupported' ? 'error' : 'off'} pulse={monitoring}>
                {t(
                  `modules.queue-sense.status.${
                    monitoring ? 'listening' : speech.status === 'denied' ? 'micDenied' : speech.status === 'unsupported' ? 'micUnsupported' : 'idle'
                  }`,
                )}
              </StatusPill>
              {monitoring && (
                <span className="text-sm text-ink-soft flex items-center gap-1.5">
                  <Clock size={14} aria-hidden="true" />
                  {formatDuration(speech.elapsed)}
                </span>
              )}
            </div>
          }
        />
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <div className="w-44">
              <Field label={t('modules.queue-sense.yourNumber')} htmlFor="qs-number">
                <TextInput
                  id="qs-number"
                  inputMode="text"
                  value={queueInput}
                  onChange={(e) => setQueueInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder="105 / A105 / 007"
                  disabled={monitoring}
                />
              </Field>
            </div>
            {!monitoring ? (
              <Button size="lg" onClick={startMonitoring} disabled={!validQueue}>
                <Play size={20} aria-hidden="true" />
                {t('modules.queue-sense.start')}
              </Button>
            ) : (
              <Button size="lg" variant="danger" onClick={stopMonitoring}>
                <Square size={20} aria-hidden="true" />
                {t('modules.queue-sense.stop')}
              </Button>
            )}
          </div>
          {queueInput && !validQueue && <p className="mt-2 text-sm text-ink-soft">{t('modules.queue-sense.invalidNumber')}</p>}
          {!speech.supported && <p className="mt-3 text-sm text-ink-soft">{t('modules.talk-together.recognitionUnsupported')}</p>}
        </CardContent>
      </Card>

      {/* Live status board */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader title={t('modules.queue-sense.latestNumber')} />
          <CardContent>
            <p className="text-4xl font-extrabold text-ink" aria-live="polite">
              {latestQueue ?? '—'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.queue-sense.counter')} />
          <CardContent>
            <p className="text-4xl font-extrabold text-ink" aria-live="polite">
              {latestCounter !== undefined ? latestCounter : '—'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.queue-sense.matchStatus')} />
          <CardContent>
            <p
              className={cn('text-xl font-bold', latestAnnouncement?.verdict === 'confirmed' ? 'text-[#8A6D1A]' : 'text-ink-soft')}
              aria-live="polite"
            >
              {latestAnnouncement?.verdict === 'confirmed'
                ? t('modules.queue-sense.matchCalled')
                : latestAnnouncement?.verdict === 'possible'
                  ? t('modules.queue-sense.possibleMatch')
                  : t('modules.queue-sense.matchWaiting')}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Announcement transcript */}
      <Card>
        <CardHeader title={t('modules.queue-sense.transcription')} icon={<Mic size={20} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          <div className="min-h-16 rounded-2xl bg-surface p-4 text-lg text-ink" aria-live="polite">
            {speech.interim ? (
              <span className="italic text-ink-soft">{speech.interim}…</span>
            ) : latestAnnouncement ? (
              latestAnnouncement.raw
            ) : (
              <span className="text-ink-soft">{t('modules.queue-sense.transcriptionEmpty')}</span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* History */}
      <Card>
        <CardHeader
          title={t('modules.queue-sense.history')}
          actions={
            announcements.length > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setAnnouncements([])}>
                <X size={16} aria-hidden="true" />
                {t('modules.hear-home.clearHistory')}
              </Button>
            )
          }
        />
        <CardContent>
          {announcements.length === 0 ? (
            <EmptyState title={t('modules.queue-sense.historyEmpty')}>{t('modules.queue-sense.transcriptionEmpty')}</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-ink/5">
              {announcements.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-3 first:pt-0">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'grid place-items-center w-10 h-10 rounded-xl shrink-0 font-bold text-sm',
                      a.verdict === 'confirmed'
                        ? 'bg-yellow-soft text-ink'
                        : a.verdict === 'possible'
                          ? 'bg-lavender-soft text-ink'
                          : 'bg-surface text-ink-soft',
                    )}
                  >
                    {a.verdict === 'confirmed' ? '✓' : a.verdict === 'possible' ? '?' : '—'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink truncate">{a.raw}</p>
                    <p className="text-sm text-ink-soft">
                      {formatTimestamp(a.timestamp, language)}
                      {a.parsed.queueIds.length > 0 && ` · ${t('modules.queue-sense.queue')}: ${a.parsed.queueIds.join(', ')}`}
                      {a.parsed.counters.length > 0 && ` · ${t('modules.queue-sense.counter')}: ${a.parsed.counters.join(', ')}`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
