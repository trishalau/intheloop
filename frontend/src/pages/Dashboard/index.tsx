import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { ArrowRight, Camera, Mic, Video, Volume2 } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { EVERYDAY_MODULES, FLAGSHIP_MODULES, getModule, type ModuleConfig } from '@/config/modules'
import { HeroIllustration } from '@/components/shared/HeroIllustration'
import { QuickPhrases } from '@/components/shared/QuickPhrases'
import { useActivity } from '@/hooks/useActivity'
import { getModule as getModuleConfig } from '@/config/modules'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/Feedback'
import audioService from '@/services/audioService'
import cameraService from '@/services/cameraService'
import textToSpeechService from '@/services/textToSpeechService'
import { api } from '@/services/api'
import { formatTimestamp } from '@/utils/helpers'
import { cn } from '@/utils/helpers'

const QUICK_PHRASES = [
  'I am deaf. Please type your response.',
  'Could you speak more slowly?',
  'Please write that down.',
  'Could you repeat that?',
]

function FeatureCard({ module, ctaLabel }: { module: ModuleConfig; ctaLabel: string }) {
  return (
    <Link
      to={module.route}
      className={cn(
        'group card-surface p-6 flex flex-col gap-4 transition-transform focus-within:-translate-y-0.5 hover:-translate-y-0.5',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('grid place-items-center w-14 h-14 rounded-2xl', module.tint.bg)}
      >
        <module.icon size={28} className="text-purple-deep" aria-hidden="true" />
      </span>
      <div>
        <h3 className="text-xl font-bold text-ink">{module.name}</h3>
        <p className="mt-1.5 text-ink-soft leading-relaxed">{module.description}</p>
      </div>
      <span className="mt-auto inline-flex items-center gap-2 font-semibold text-purple-deep">
        {ctaLabel}
        <ArrowRight size={18} aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
      </span>
    </Link>
  )
}

function EverydayCard({ module }: { module: ModuleConfig }) {
  return (
    <Link
      to={module.route}
      className="group card-surface p-5 flex items-start gap-4 transition-transform hover:-translate-y-0.5 focus-within:-translate-y-0.5"
    >
      <span aria-hidden="true" className={cn('grid place-items-center w-11 h-11 rounded-xl shrink-0', module.tint.bg)}>
        <module.icon size={22} className="text-purple-deep" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h3 className="font-bold text-ink">{module.name}</h3>
        <p className="mt-1 text-sm text-ink-soft leading-relaxed">{module.description}</p>
      </div>
    </Link>
  )
}

function DeviceReadiness() {
  const { t } = useI18n()
  const [micStatus, setMicStatus] = useState<'checking' | 'available' | 'unavailable'>('checking')
  const [cameraStatus, setCameraStatus] = useState<'checking' | 'available' | 'unavailable'>('checking')
  const [backendOk, setBackendOk] = useState<'checking' | 'ok' | 'down'>('checking')

  // Availability probes only — no permission prompts on load.
  useEffect(() => {
    void audioService.checkAvailability().then((s) => setMicStatus(s === 'unavailable' ? 'unavailable' : 'available'))
    void cameraService.checkAvailability().then((s) => setCameraStatus(s === 'unavailable' ? 'unavailable' : 'available'))
    const controller = new AbortController()
    void api
      .health(controller.signal)
      .then((h) => setBackendOk(h.status === 'ok' ? 'ok' : 'down'))
      .catch(() => setBackendOk('down'))
    // Start YAMNet's background load while the dashboard is visible, so
    // HearHome is more likely to be ready when the user opens it.
    void api.capabilities(controller.signal).catch(() => undefined)
    return () => controller.abort()
  }, [])

  const rows = [
    { icon: Mic, available: micStatus === 'available', labelAvailable: t('dashboard.micAvailable'), labelUnavailable: t('dashboard.micUnavailable') },
    { icon: Camera, available: cameraStatus === 'available', labelAvailable: t('dashboard.cameraAvailable'), labelUnavailable: t('dashboard.cameraUnavailable') },
    { icon: Volume2, available: textToSpeechService.isSupported(), labelAvailable: t('dashboard.ttsAvailable'), labelUnavailable: t('dashboard.ttsUnavailable') },
    {
      icon: Video,
      available: backendOk === 'ok',
      labelAvailable: 'intheloop. service connected',
      labelUnavailable: backendOk === 'checking' ? 'Connecting to intheloop. service…' : 'intheloop. service offline',
    },
  ]

  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {rows.map((row) => (
        <li key={row.labelAvailable} className="flex items-center gap-2.5 text-sm">
          <row.icon size={18} aria-hidden="true" className="text-ink-soft shrink-0" />
          <span className={cn('font-medium truncate', row.available ? 'text-ink' : 'text-ink-soft')}>
            {row.available ? row.labelAvailable : row.labelUnavailable}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              'ml-auto h-2.5 w-2.5 rounded-full shrink-0',
              row.available ? 'bg-[#2E7D5B]' : 'bg-ink-soft/40',
            )}
          />
          <span className="sr-only">{row.available ? t('common.available') : t('common.notAvailable')}</span>
        </li>
      ))}
    </ul>
  )
}

function RecentActivity() {
  const { t, language } = useI18n()
  const { records } = useActivity()
  const recent = records.slice(0, 4)

  if (recent.length === 0) {
    return (
      <EmptyState icon={<Mic size={28} aria-hidden="true" />} title={t('dashboard.recentActivityEmpty')}>
        {t('activity.emptyHint')}
      </EmptyState>
    )
  }

  return (
    <ul className="flex flex-col divide-y divide-ink/5">
      {recent.map((record) => {
        const mod = record.moduleId !== 'general' ? getModuleConfig(record.moduleId) : null
        return (
          <li key={record.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            {mod && (
              <span aria-hidden="true" className={cn('grid place-items-center w-10 h-10 rounded-xl shrink-0', mod.tint.bg)}>
                <mod.icon size={20} className="text-purple-deep" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink truncate">{record.title}</p>
              <p className="text-sm text-ink-soft truncate">
                {formatTimestamp(record.timestamp, language)}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export default function Dashboard() {
  const { t } = useI18n()
  const ctaLabels = useMemo<Record<string, string>>(
    () => ({
      'hear-home': t('dashboard.startListening'),
      'talk-together': t('dashboard.startConversation'),
      'sign-bridge': t('dashboard.startSigning'),
    }),
    [t],
  )

  return (
    <div className="flex flex-col gap-8">
      {/* Hero */}
      <section className="card-surface overflow-hidden" aria-labelledby="hero-heading">
        <div className="flex flex-col-reverse sm:flex-row items-center gap-6 p-6 sm:p-8">
          <div className="flex-1 min-w-0">
            <h2 id="hero-heading" className="text-2xl sm:text-3xl font-extrabold leading-tight text-ink">
              {t('dashboard.heroTitle')}
            </h2>
            <p className="mt-3 text-ink-soft leading-relaxed sm:text-lg">{t('dashboard.heroSupport')}</p>
          </div>
          <div className="shrink-0 w-full max-w-[280px] sm:max-w-[340px]">
            <HeroIllustration className="w-full h-auto" />
          </div>
        </div>
      </section>

      {/* Flagship tools */}
      <section aria-labelledby="featured-heading">
        <div className="flex items-end justify-between gap-4 mb-4">
          <h2 id="featured-heading" className="text-xl font-bold text-ink">
            {t('dashboard.featuredTools')}
          </h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FLAGSHIP_MODULES.map((mod) => (
            <FeatureCard key={mod.id} module={mod} ctaLabel={ctaLabels[mod.id]} />
          ))}
        </div>
      </section>

      {/* Everyday tools */}
      <section aria-labelledby="everyday-heading">
        <h2 id="everyday-heading" className="text-xl font-bold text-ink mb-4">
          {t('dashboard.everydayTools')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {EVERYDAY_MODULES.map((mod) => (
            <EverydayCard key={mod.id} module={mod} />
          ))}
        </div>
      </section>

      {/* Loop Assistant shortcut */}
      <section aria-labelledby="assistant-heading">
        <Link
          to="/assistant"
          className="card-surface p-6 flex items-start gap-4 transition-transform hover:-translate-y-0.5 focus-within:-translate-y-0.5"
        >
          <span aria-hidden="true" className="grid place-items-center w-14 h-14 rounded-2xl bg-lavender-soft shrink-0">
            <Sparkles size={28} className="text-purple-deep" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-ink">{t('modules.assistant.name')}</h3>
            <p className="mt-1.5 text-ink-soft leading-relaxed">{t('modules.assistant.description')}</p>
          </div>
        </Link>
      </section>

      {/* Quick communication */}
      <section aria-labelledby="quick-phrases-heading">
        <Card>
          <CardHeader title={t('dashboard.quickPhrases')} description={t('dashboard.quickPhrasesHint')} />
          <CardContent>
            <QuickPhrases phrases={QUICK_PHRASES} />
          </CardContent>
        </Card>
      </section>

      {/* Recent activity + device readiness */}
      <section className="grid gap-4 lg:grid-cols-2" aria-label={t('dashboard.recentActivity')}>
        <Card>
          <CardHeader
            title={t('dashboard.recentActivity')}
            actions={
              <Link
                to="/activity"
                className="inline-flex items-center gap-1 text-sm font-semibold text-purple-deep hover:underline"
              >
                {t('dashboard.viewAll')}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            }
          />
          <CardContent>
            <RecentActivity />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('dashboard.deviceReadiness')} description={t('dashboard.deviceReadinessHint')} />
          <CardContent>
            <DeviceReadiness />
          </CardContent>
        </Card>
      </section>
    </div>
  )
}

export { getModule }
