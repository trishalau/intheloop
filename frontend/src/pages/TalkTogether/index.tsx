import { useEffect, useRef, useState } from 'react'
import { MessageSquare, Play, Save, Square, Users } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { useMicrophone } from '@/hooks/useMicrophone'
import { useActivity } from '@/hooks/useActivity'
import { SpeechLanguageSelect } from '@/layouts/AppLayout'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PhaseNotice, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { TextArea } from '@/components/ui/Input'
import textToSpeechService from '@/services/textToSpeechService'
import { formatDuration } from '@/utils/helpers'
import { useSettings } from '@/contexts/SettingsContext'
import { cn } from '@/utils/helpers'

const CATCH_UP_OPTIONS = [
  { key: '1', minutes: 1 },
  { key: '5', minutes: 5 },
  { key: '10', minutes: 10 },
  { key: 'all', minutes: null },
] as const

export default function TalkTogether() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('talk-together')
  const { micState, start, stop } = useMicrophone()
  const { record } = useActivity()
  const [elapsed, setElapsed] = useState(0)
  const [response, setResponse] = useState('')
  const startedAt = useRef<number | null>(null)
  const conversationActive = micState === 'active'

  useEffect(() => {
    if (!conversationActive) return
    startedAt.current = Date.now()
    setElapsed(0)
    const timer = setInterval(() => {
      if (startedAt.current) setElapsed((Date.now() - startedAt.current) / 1000)
    }, 1000)
    return () => clearInterval(timer)
  }, [conversationActive])

  const handleEnd = () => {
    if (startedAt.current !== null) {
      const minutes = Math.max(1, Math.round((Date.now() - startedAt.current) / 60000))
      record({
        moduleId: 'talk-together',
        activityType: 'conversation',
        title: 'Conversation session ended',
        description: 'Microphone was open for live captions.',
        metadata: { minutes },
      })
    }
    startedAt.current = null
    stop()
  }

  const speakResponse = () => {
    if (!response.trim()) return
    void textToSpeechService
      .speak(response, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.talk-together.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.talk-together.description')}</p>
        </div>
      </div>

      <PhaseNotice phase={t('modules.talk-together.phase3Notice')}>
        <p>{t('modules.talk-together.consent')}</p>
      </PhaseNotice>

      {/* Controls */}
      <Card>
        <CardHeader
          title={t('modules.talk-together.start')}
          icon={<Users size={22} aria-hidden="true" className="text-purple-deep" />}
          actions={
            <StatusPill state={conversationActive ? 'on' : micState === 'denied' ? 'error' : 'off'} pulse={conversationActive}>
              {conversationActive ? t('modules.talk-together.timer') + ' ' + formatDuration(elapsed) : t('common.stop')}
            </StatusPill>
          }
        />
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-56">
              <SpeechLanguageSelect id="tt-speech-language" />
            </div>
            <div className="flex gap-3">
              {!conversationActive ? (
                <Button size="lg" onClick={() => void start()}>
                  <Play size={20} aria-hidden="true" />
                  {t('modules.talk-together.start')}
                </Button>
              ) : (
                <Button size="lg" variant="danger" onClick={handleEnd}>
                  <Square size={20} aria-hidden="true" />
                  {t('modules.talk-together.end')}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Live captions */}
      <Card>
        <CardHeader title={t('modules.talk-together.captions')} />
        <CardContent>
          <div
            aria-live="polite"
            className="min-h-40 rounded-2xl bg-surface p-6 text-2xl font-semibold text-ink leading-relaxed"
          >
            <EmptyState title={t('modules.talk-together.captionsEmpty')} />
          </div>
        </CardContent>
      </Card>

      {/* Catch me up + panels */}
      <Card>
        <CardHeader title={t('modules.talk-together.catchMeUp')} description={t('modules.talk-together.catchMeUpHint')} />
        <CardContent>
          <div className="flex flex-wrap gap-2.5" role="group" aria-label={t('modules.talk-together.catchMeUp')}>
            {CATCH_UP_OPTIONS.map((opt) => (
              <Button key={opt.key} variant="secondary" disabled title={t('modules.talk-together.phase3Notice')}>
                {t(`modules.talk-together.catchMeUpOptions.${opt.key}`)}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('modules.talk-together.topic')} />
          <CardContent>
            <EmptyState title={t('modules.talk-together.topicEmpty')} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.talk-together.important')} />
          <CardContent>
            <EmptyState title={t('modules.talk-together.importantEmpty')} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.talk-together.transcript')} icon={<MessageSquare size={20} aria-hidden="true" className="text-purple-deep" />} />
          <CardContent>
            <EmptyState title={t('modules.talk-together.transcriptEmpty')} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.talk-together.summary')} />
          <CardContent>
            <EmptyState title={t('modules.talk-together.summaryEmpty')} />
          </CardContent>
        </Card>
      </div>

      {/* Ask + respond */}
      <Card>
        <CardHeader title={t('modules.talk-together.ask')} />
        <CardContent>
          <TextArea
            rows={2}
            placeholder={t('modules.talk-together.askPlaceholder')}
            aria-label={t('modules.talk-together.ask')}
            disabled
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader title={t('modules.talk-together.typeResponse')} />
        <CardContent>
          <TextArea
            rows={3}
            placeholder={t('modules.talk-together.responsePlaceholder')}
            aria-label={t('modules.talk-together.typeResponse')}
            value={response}
            onChange={(e) => setResponse(e.target.value)}
          />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button onClick={speakResponse} disabled={!response.trim()}>
              {t('common.speak')}
            </Button>
            <Button variant="secondary" disabled title={t('modules.talk-together.phase3Notice')}>
              <Save size={18} aria-hidden="true" />
              {t('modules.talk-together.save')}
            </Button>
            <Button variant="secondary" disabled title={t('modules.talk-together.phase3Notice')}>
              {t('modules.talk-together.export')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
