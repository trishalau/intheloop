import { useEffect, useState } from 'react'
import { Bell, History, Pause, Play, Settings2, Square } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { useMicrophone } from '@/hooks/useMicrophone'
import { useAudioLevel } from '@/hooks/useAudioLevel'
import { useActivity } from '@/hooks/useActivity'
import { AudioLevelVisualiser } from '@/components/accessibility/AudioLevelVisualiser'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PhaseNotice, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { cn } from '@/utils/helpers'

const SOUND_CATEGORY_KEYS = [
  'doorbell',
  'knock',
  'phone',
  'dog',
  'timer',
  'appliance',
  'speech',
  'music',
] as const

const DEFAULT_ENABLED = ['doorbell', 'knock', 'phone', 'timer']

function ModuleHeader({ moduleId }: { moduleId: 'hear-home' }) {
  const { t } = useI18n()
  const mod = getModule(moduleId)
  return (
    <div className="flex items-start gap-4">
      <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
        <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
      </span>
      <div>
        <h2 className="text-2xl font-extrabold text-ink">{t('modules.hear-home.name')}</h2>
        <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.hear-home.description')}</p>
      </div>
    </div>
  )
}

export default function HearHome() {
  const { t } = useI18n()
  const { micState, start, stop, supported } = useMicrophone()
  const { level } = useAudioLevel()
  const { record } = useActivity()
  const [paused, setPaused] = useState(false)
  const [enabledSounds, setEnabledSounds] = useState<string[]>(DEFAULT_ENABLED)

  // Keep listening/pause state in sync: pausing simply suspends level display
  // while the stream stays live; stopping fully releases the mic.
  const listening = micState === 'active' && !paused

  // Record a genuine listening session when the user stops listening.
  const [sessionStart, setSessionStart] = useState<number | null>(null)
  useEffect(() => {
    if (micState === 'active' && sessionStart === null) setSessionStart(Date.now())
  }, [micState, sessionStart])

  const handleStop = () => {
    if (sessionStart !== null) {
      const minutes = Math.max(1, Math.round((Date.now() - sessionStart) / 60000))
      record({
        moduleId: 'hear-home',
        activityType: 'listening-session',
        title: 'Listening session ended',
        description: `Microphone was listening for about ${minutes} min.`,
        metadata: { minutes },
      })
    }
    setSessionStart(null)
    setPaused(false)
    stop()
  }

  const statusKey =
    micState === 'active' ? (paused ? 'status.paused' : 'status.listening') : `status.${micState}`

  return (
    <div className="flex flex-col gap-6">
      <ModuleHeader moduleId="hear-home" />

      <PhaseNotice phase={t('modules.hear-home.phase2Notice')}>
        <p>{t('modules.hear-home.consent')}</p>
      </PhaseNotice>

      {/* Listening controls */}
      <Card>
        <CardHeader
          title={t('modules.hear-home.start')}
          description={t('modules.hear-home.visualiserHint')}
          icon={<Bell size={22} aria-hidden="true" className="text-purple-deep" />}
          actions={<StatusPill state={micState === 'active' ? 'on' : micState === 'denied' || micState === 'error' ? 'error' : 'off'} pulse={listening}>{t(`modules.hear-home.${statusKey}`)}</StatusPill>}
        />
        <CardContent>
          <div className="flex flex-wrap gap-3">
            {micState !== 'active' ? (
              <Button size="lg" onClick={() => void start()} disabled={!supported}>
                <Play size={20} aria-hidden="true" />
                {t('modules.hear-home.start')}
              </Button>
            ) : (
              <>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => setPaused((p) => !p)}
                  aria-pressed={paused}
                >
                  {paused ? <Play size={20} aria-hidden="true" /> : <Pause size={20} aria-hidden="true" />}
                  {paused ? t('common.resume') : t('modules.hear-home.pause')}
                </Button>
                <Button size="lg" variant="danger" onClick={handleStop}>
                  <Square size={20} aria-hidden="true" />
                  {t('modules.hear-home.stop')}
                </Button>
              </>
            )}
          </div>

          <div className="mt-6">
            <AudioLevelVisualiser level={level} active={listening} />
          </div>

          <p className="mt-3 text-sm text-ink-soft">
            {t('modules.hear-home.micStatus')}:{' '}
            <strong>
              {micState === 'unsupported'
                ? t('errors.micUnsupported')
                : micState === 'denied'
                  ? t('errors.micDenied')
                  : t(`modules.hear-home.${statusKey}`)}
            </strong>
          </p>
        </CardContent>
      </Card>

      {/* Latest detected sound */}
      <Card>
        <CardHeader title={t('modules.hear-home.latest')} />
        <CardContent>
          <EmptyState title={t('modules.hear-home.latestEmpty')}>
            {t('modules.hear-home.categoriesHint')}
          </EmptyState>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* History */}
        <Card>
          <CardHeader title={t('modules.hear-home.history')} icon={<History size={20} aria-hidden="true" className="text-purple-deep" />} />
          <CardContent>
            <EmptyState title={t('modules.hear-home.historyEmpty')} />
          </CardContent>
        </Card>

        {/* Categories + preferences */}
        <Card>
          <CardHeader
            title={t('modules.hear-home.categories')}
            description={t('modules.hear-home.preferencesHint')}
            icon={<Settings2 size={20} aria-hidden="true" className="text-purple-deep" />}
          />
          <CardContent>
            <fieldset>
              <legend className="sr-only">{t('modules.hear-home.preferences')}</legend>
              <ul className="grid gap-2.5 sm:grid-cols-2">
                {SOUND_CATEGORY_KEYS.map((key) => {
                  const checked = enabledSounds.includes(key)
                  return (
                    <li key={key}>
                      <label className="flex items-center gap-3 rounded-xl border border-ink/10 bg-surface/50 px-4 py-3 tap-target cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEnabledSounds((prev) =>
                              checked ? prev.filter((k) => k !== key) : [...prev, key],
                            )
                          }
                          className="h-5 w-5 accent-[#7250A8]"
                        />
                        <span className="font-medium text-ink">{t(`modules.hear-home.categoriesList.${key}`)}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </fieldset>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
