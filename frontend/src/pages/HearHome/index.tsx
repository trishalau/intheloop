import { useState } from 'react'
import {
  Bell,
  Clock,
  Eye,
  EyeOff,
  History,
  Maximize2,
  Pause,
  Play,
  Settings2,
  Square,
  Trash2,
} from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { useSoundRecognition } from '@/hooks/useSoundRecognition'
import { useAudioLevel } from '@/hooks/useAudioLevel'
import { AudioLevelVisualiser } from '@/components/accessibility/AudioLevelVisualiser'
import { SoundDetectionCard, categoryVisual } from '@/components/shared/SoundDetectionCard'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { formatDuration, formatTimestamp, cn } from '@/utils/helpers'
import type { PipelineStatus } from '@/services/soundRecognitionService'

// Categories in display order with grouping.
const CATEGORY_GROUPS: { key: string; categories: string[] }[] = [
  { key: 'door', categories: ['doorbell', 'knock'] },
  { key: 'devices', categories: ['phone', 'alarm', 'microwave'] },
  { key: 'household', categories: ['appliance', 'water'] },
  { key: 'people', categories: ['speech', 'laughter', 'baby_crying'] },
  { key: 'animals', categories: ['dog', 'cat'] },
  { key: 'outdoor', categories: ['vehicle_horn', 'rain'] },
  { key: 'entertainment', categories: ['music'] },
]

const STATUS_LABEL_KEYS: Record<PipelineStatus, { key: string; tone: 'on' | 'off' | 'error' }> = {
  idle: { key: 'status.idle', tone: 'off' },
  'requesting-mic': { key: 'status.requesting', tone: 'off' },
  'model-loading': { key: 'status.modelLoading', tone: 'off' },
  listening: { key: 'status.listening', tone: 'on' },
  paused: { key: 'status.paused', tone: 'off' },
  'mic-denied': { key: 'status.micDenied', tone: 'error' },
  'mic-unsupported': { key: 'status.micUnsupported', tone: 'error' },
  'model-unavailable': { key: 'status.modelUnavailable', tone: 'error' },
  'network-error': { key: 'status.networkError', tone: 'error' },
  interrupted: { key: 'status.interrupted', tone: 'error' },
}

export default function HearHome() {
  const { t, language } = useI18n()
  const mod = getModule('hear-home')
  const { status, history, latest, elapsed, prefs, updatePrefs, start, pause, resume, stop, deleteEvent, clearHistory } =
    useSoundRecognition()
  const { level } = useAudioLevel()
  const [filter, setFilter] = useState<string>('all')
  const [confirmClear, setConfirmClear] = useState(false)

  const running = status === 'listening' || status === 'paused'
  const statusInfo = STATUS_LABEL_KEYS[status]
  const filtered = filter === 'all' ? history : history.filter((e) => e.category === filter)
  const canStart = status !== 'listening' && status !== 'model-loading' && status !== 'requesting-mic'

  const labels = {
    detected: t('modules.hear-home.detectedWord'),
    justNow: t('modules.hear-home.justNow'),
    modelScore: t('modules.hear-home.modelScore'),
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.hear-home.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.hear-home.description')}</p>
        </div>
      </div>

      <Alert tone="info" className="text-sm">
        {t('modules.hear-home.privacyNote')}
      </Alert>

      {/* Monitoring controls */}
      <Card>
        <CardHeader
          title={t('modules.hear-home.monitoringTitle')}
          icon={<Bell size={22} aria-hidden="true" className="text-purple-deep" />}
          actions={
            <div className="flex flex-col items-end gap-2">
              <StatusPill state={statusInfo.tone} pulse={status === 'listening'}>
                {t(`modules.hear-home.${statusInfo.key}`)}
              </StatusPill>
              {running && (
                <span className="text-sm text-ink-soft flex items-center gap-1.5">
                  <Clock size={14} aria-hidden="true" />
                  {formatDuration(elapsed)}
                </span>
              )}
            </div>
          }
        />
        <CardContent>
          <div className="flex flex-wrap gap-3">
            {canStart && (
              <Button size="lg" onClick={() => void start()}>
                <Play size={20} aria-hidden="true" />
                {t('modules.hear-home.start')}
              </Button>
            )}
            {status === 'listening' && (
              <Button size="lg" variant="secondary" onClick={pause}>
                <Pause size={20} aria-hidden="true" />
                {t('modules.hear-home.pause')}
              </Button>
            )}
            {status === 'paused' && (
              <Button size="lg" onClick={resume}>
                <Play size={20} aria-hidden="true" />
                {t('modules.hear-home.resume')}
              </Button>
            )}
            {running && (
              <Button size="lg" variant="danger" onClick={stop}>
                <Square size={20} aria-hidden="true" />
                {t('modules.hear-home.stop')}
              </Button>
            )}
          </div>

          {/* Live visualisation — real mic levels */}
          <div className="mt-6">
            <AudioLevelVisualiser level={level} active={status === 'listening'} />
          </div>

          {status === 'mic-denied' && <p className="mt-3 text-sm text-ink-soft">{t('errors.micDenied')}</p>}
          {status === 'mic-unsupported' && <p className="mt-3 text-sm text-ink-soft">{t('errors.micUnsupported')}</p>}
          {status === 'model-unavailable' && (
            <p className="mt-3 text-sm text-ink-soft">{t('modules.hear-home.modelUnavailable')}</p>
          )}
          {status === 'network-error' && <p className="mt-3 text-sm text-ink-soft">{t('errors.backendUnavailable')}</p>}
          {status === 'interrupted' && <p className="mt-3 text-sm text-ink-soft">{t('modules.hear-home.interrupted')}</p>}
        </CardContent>
      </Card>

      {/* Latest detection */}
      <Card>
        <CardHeader title={t('modules.hear-home.latest')} />
        <CardContent>
          {latest ? (
            <SoundDetectionCard event={latest} showScore={prefs.showScores} label={labels} />
          ) : (
            <EmptyState icon={<Bell size={28} aria-hidden="true" />} title={t('modules.hear-home.latestEmpty')}>
              {t('modules.hear-home.latestEmptyHint')}
            </EmptyState>
          )}
        </CardContent>
      </Card>

      {/* History */}
      <Card>
        <CardHeader
          title={t('modules.hear-home.history')}
          icon={<History size={20} aria-hidden="true" className="text-purple-deep" />}
          actions={
            history.length > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setConfirmClear(true)}>
                <Trash2 size={16} aria-hidden="true" />
                {t('modules.hear-home.clearHistory')}
              </Button>
            )
          }
        />
        <CardContent>
          {history.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label={t('modules.hear-home.filter')}>
              <button
                type="button"
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors',
                  filter === 'all' ? 'bg-purple-deep text-white' : 'bg-surface text-ink-soft hover:text-ink',
                )}
              >
                {t('modules.hear-home.filterAll')}
              </button>
              {[...new Set(history.map((e) => e.category))].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={filter === cat}
                  onClick={() => setFilter(cat)}
                  className={cn(
                    'rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors',
                    filter === cat ? 'bg-purple-deep text-white' : 'bg-surface text-ink-soft hover:text-ink',
                  )}
                >
                  {categoryVisual(cat).label}
                </button>
              ))}
            </div>
          )}

          {filtered.length === 0 ? (
            <EmptyState title={t('modules.hear-home.historyEmpty')}>{t('modules.hear-home.historyEmptyHint')}</EmptyState>
          ) : (
            <ol className="flex flex-col divide-y divide-ink/5">
              {filtered.map((event) => {
                const visual = categoryVisual(event.category)
                const Icon = visual.icon
                return (
                  <li key={event.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <span aria-hidden="true" className={cn('grid place-items-center w-10 h-10 rounded-xl shrink-0', visual.tint)}>
                      <Icon size={20} className="text-purple-deep" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink">
                        {visual.label}
                        {prefs.showScores && <span className="ml-2 text-sm text-ink-soft font-normal">{Math.round(event.score * 100)}</span>}
                      </p>
                      <p className="text-sm text-ink-soft">
                        <time dateTime={event.timestamp}>{formatTimestamp(event.timestamp, language)}</time>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteEvent(event.id)}
                      aria-label={`${t('common.delete')}: ${visual.label}`}
                      className="grid place-items-center w-11 h-11 rounded-xl text-ink-soft hover:bg-pink-soft/60 hover:text-ink transition-colors shrink-0"
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      {/* Preferences */}
      <Card>
        <CardHeader
          title={t('modules.hear-home.preferences')}
          description={t('modules.hear-home.preferencesHint')}
          icon={<Settings2 size={20} aria-hidden="true" className="text-purple-deep" />}
          actions={
            <Button variant="secondary" size="sm" onClick={() => updatePrefs({ showScores: !prefs.showScores })}>
              {prefs.showScores ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
              {prefs.showScores ? t('modules.hear-home.hideScores') : t('modules.hear-home.showScores')}
            </Button>
          }
        />
        <CardContent>
          {CATEGORY_GROUPS.map((group) => (
            <fieldset key={group.key} className="mb-4 last:mb-0">
              <legend className="text-sm font-bold text-ink mb-2">{t(`modules.hear-home.groups.${group.key}`)}</legend>
              <ul className="grid gap-2.5 sm:grid-cols-2">
                {group.categories.map((cat) => {
                  const visual = categoryVisual(cat)
                  const Icon = visual.icon
                  const disabled = prefs.disabledCategories.includes(cat)
                  const fullscreen = prefs.fullscreenCategories.includes(cat)
                  return (
                    <li key={cat} className="flex items-center gap-3 rounded-xl border border-ink/10 bg-surface/50 px-4 py-3">
                      <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!disabled}
                          onChange={() =>
                            updatePrefs({
                              disabledCategories: disabled
                                ? prefs.disabledCategories.filter((c) => c !== cat)
                                : [...prefs.disabledCategories, cat],
                            })
                          }
                          className="h-5 w-5 accent-[#7250A8]"
                          aria-label={`${visual.label}: ${disabled ? t('common.disabled') : t('common.enabled')}`}
                        />
                        <Icon size={18} aria-hidden="true" className="text-purple-deep shrink-0" />
                        <span className="font-medium text-ink truncate">{visual.label}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          updatePrefs({
                            fullscreenCategories: fullscreen
                              ? prefs.fullscreenCategories.filter((c) => c !== cat)
                              : [...prefs.fullscreenCategories, cat],
                          })
                        }
                        aria-pressed={fullscreen}
                        aria-label={`${visual.label}: ${t('modules.hear-home.fullscreenAlert')}`}
                        title={t('modules.hear-home.fullscreenAlert')}
                        className={cn(
                          'grid place-items-center w-9 h-9 rounded-lg transition-colors',
                          fullscreen ? 'bg-purple-deep text-white' : 'bg-white border border-ink/10 text-ink-soft hover:text-ink',
                        )}
                      >
                        <Maximize2 size={16} aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </fieldset>
          ))}
        </CardContent>
      </Card>

      {/* Clear-history confirmation */}
      {confirmClear && (
        <div role="dialog" aria-modal="true" aria-labelledby="hh-clear-title" className="fixed inset-0 z-50 grid place-items-center p-4">
          <button type="button" aria-label={t('common.close')} className="absolute inset-0 bg-ink/30 backdrop-blur-sm" onClick={() => setConfirmClear(false)} />
          <div className="relative card-surface bg-white p-6 max-w-md w-full">
            <h3 id="hh-clear-title" className="text-lg font-bold text-ink">
              {t('modules.hear-home.clearConfirmTitle')}
            </h3>
            <p className="mt-2 text-ink-soft">{t('modules.hear-home.clearConfirmBody')}</p>
            <div className="mt-5 flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirmClear(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  clearHistory()
                  setConfirmClear(false)
                }}
              >
                {t('modules.hear-home.clearHistory')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
