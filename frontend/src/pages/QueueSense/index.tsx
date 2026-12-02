import { useEffect, useState } from 'react'
import { BellRing, Play, Square } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { useMicrophone } from '@/hooks/useMicrophone'
import { useActivity } from '@/hooks/useActivity'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PhaseNotice, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { TextInput, Field } from '@/components/ui/Input'
import { cn } from '@/utils/helpers'

export default function QueueSense() {
  const { t } = useI18n()
  const mod = getModule('queue-sense')
  const { micState, start, stop } = useMicrophone()
  const { record } = useActivity()
  const [queueNumber, setQueueNumber] = useState('')
  const [matched, setMatched] = useState(false)
  const monitoring = micState === 'active'

  // Release the mic and record the session when monitoring stops.
  const [monitorStart, setMonitorStart] = useState<number | null>(null)
  useEffect(() => {
    if (micState === 'active' && monitorStart === null) setMonitorStart(Date.now())
  }, [micState, monitorStart])

  const handleStop = () => {
    if (monitorStart !== null) {
      record({
        moduleId: 'queue-sense',
        activityType: 'monitoring-session',
        title: 'Queue monitoring ended',
        description: `Watched for queue number ${queueNumber || '(not set)'}.`,
      })
    }
    setMonitorStart(null)
    setMatched(false)
    stop()
  }

  const validNumber = /^\d{1,4}$/.test(queueNumber.trim())

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.queue-sense.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.queue-sense.description')}</p>
        </div>
      </div>

      <PhaseNotice phase={t('modules.queue-sense.phase5Notice')}>
        <p>{t('modules.queue-sense.consent')}</p>
      </PhaseNotice>

      {/* Matching status — big visual feedback when a match arrives */}
      {matched && (
        <div role="alert" className="card-surface bg-yellow-soft p-6 text-center">
          <BellRing size={32} className="mx-auto text-[#8A6D1A]" aria-hidden="true" />
          <p className="mt-2 text-2xl font-extrabold text-ink">{t('modules.queue-sense.matchCalled')}</p>
          <p className="mt-1 text-ink-soft">
            {t('modules.queue-sense.yourNumber')} {queueNumber}
          </p>
        </div>
      )}

      <Card>
        <CardHeader
          title={t('modules.queue-sense.start')}
          actions={
            <StatusPill state={monitoring ? 'on' : micState === 'denied' ? 'error' : 'off'} pulse={monitoring}>
              {t(`modules.queue-sense.status.${micState === 'active' ? 'listening' : micState}`)}
            </StatusPill>
          }
        />
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <div className="w-40">
              <Field label={t('modules.queue-sense.yourNumber')} htmlFor="qs-number">
                <TextInput
                  id="qs-number"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={queueNumber}
                  onChange={(e) => setQueueNumber(e.target.value.replace(/\D/g, ''))}
                  placeholder={t('modules.queue-sense.numberPlaceholder')}
                  disabled={monitoring}
                />
              </Field>
            </div>
            <div className="flex gap-3">
              {!monitoring ? (
                <Button size="lg" onClick={() => void start()} disabled={!validNumber}>
                  <Play size={20} aria-hidden="true" />
                  {t('modules.queue-sense.start')}
                </Button>
              ) : (
                <Button size="lg" variant="danger" onClick={handleStop}>
                  <Square size={20} aria-hidden="true" />
                  {t('modules.queue-sense.stop')}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Status board */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader title={t('modules.queue-sense.latestNumber')} />
          <CardContent>
            <p className="text-5xl font-extrabold text-ink" aria-live="polite">
              {t('modules.queue-sense.latestNumberEmpty')}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.queue-sense.counter')} />
          <CardContent>
            <p className="text-5xl font-extrabold text-ink">{t('modules.queue-sense.counterEmpty')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.queue-sense.matchStatus')} />
          <CardContent>
            <p className={cn('text-xl font-bold', matched ? 'text-[#8A6D1A]' : 'text-ink-soft')} aria-live="polite">
              {matched ? t('modules.queue-sense.matchCalled') : t('modules.queue-sense.matchWaiting')}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader title={t('modules.queue-sense.transcription')} />
        <CardContent>
          <EmptyState title={t('modules.queue-sense.transcriptionEmpty')} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader title={t('modules.queue-sense.history')} />
        <CardContent>
          <EmptyState title={t('modules.queue-sense.historyEmpty')} />
        </CardContent>
      </Card>
    </div>
  )
}
