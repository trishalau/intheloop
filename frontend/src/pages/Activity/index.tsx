import { useMemo, useState } from 'react'
import { History, Trash2 } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { MODULES, getModule } from '@/config/modules'
import { useActivity } from '@/hooks/useActivity'
import { Card, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { EmptyState, Alert } from '@/components/ui/Feedback'
import { formatTimestamp } from '@/utils/helpers'
import { cn } from '@/utils/helpers'

function relativeTime(iso: string, t: (key: string) => string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const minutes = Math.floor(diffMs / 60000)
  if (minutes < 1) return t('activity.justNow')
  if (minutes < 60) return `${minutes} ${t('activity.minutesAgo')}`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ${t('activity.hoursAgo')}`
  return `${Math.floor(hours / 24)} ${t('activity.daysAgo')}`
}

export default function Activity() {
  const { t, language } = useI18n()
  const { records, remove, clearAll } = useActivity()
  const [filter, setFilter] = useState<string>('all')
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearedNotice, setClearedNotice] = useState(false)

  const filtered = useMemo(
    () => (filter === 'all' ? records : records.filter((r) => r.moduleId === filter)),
    [records, filter],
  )

  const handleClear = () => {
    clearAll()
    setConfirmClear(false)
    setClearedNotice(true)
    setTimeout(() => setClearedNotice(false), 4000)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-extrabold text-ink">{t('activity.title')}</h2>
        <p className="mt-1 text-ink-soft">{t('activity.subtitle')}</p>
      </div>

      {clearedNotice && <Alert tone="success">{t('activity.recordsRemoved')}</Alert>}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5" role="group" aria-label={t('activity.filter')}>
        <span className="text-sm font-semibold text-ink-soft">{t('activity.filter')}:</span>
        <button
          type="button"
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
          className={cn(
            'rounded-full px-4 py-2 text-sm font-semibold tap-target transition-colors',
            filter === 'all' ? 'bg-purple-deep text-white' : 'bg-surface text-ink-soft hover:text-ink',
          )}
        >
          {t('activity.filterAll')}
        </button>
        {MODULES.map((mod) => (
          <button
            key={mod.id}
            type="button"
            aria-pressed={filter === mod.id}
            onClick={() => setFilter(mod.id)}
            className={cn(
              'rounded-full px-4 py-2 text-sm font-semibold tap-target transition-colors',
              filter === mod.id ? 'bg-purple-deep text-white' : 'bg-surface text-ink-soft hover:text-ink',
            )}
          >
            {t(`modules.${mod.id}.name`)}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState icon={<History size={28} aria-hidden="true" />} title={t('activity.empty')}>
              {t('activity.emptyHint')}
            </EmptyState>
          </CardContent>
        </Card>
      ) : (
        <ol className="flex flex-col gap-3" aria-label={t('activity.title')}>
          {filtered.map((record) => {
            const mod = record.moduleId !== 'general' ? getModule(record.moduleId) : null
            return (
              <li key={record.id}>
                <Card className="flex items-start gap-4 p-4">
                  {mod && (
                    <span aria-hidden="true" className={cn('grid place-items-center w-11 h-11 rounded-xl shrink-0', mod.tint.bg)}>
                      <mod.icon size={20} className="text-purple-deep" aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">{record.title}</p>
                    {record.description && <p className="mt-0.5 text-sm text-ink-soft leading-relaxed">{record.description}</p>}
                    <p className="mt-1.5 text-sm text-ink-soft">
                      <time dateTime={record.timestamp}>
                        {relativeTime(record.timestamp, t)} · {formatTimestamp(record.timestamp, language)}
                      </time>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(record.id)}
                    aria-label={`${t('activity.deleteOne')}: ${record.title}`}
                    title={t('activity.deleteOne')}
                    className="grid place-items-center w-11 h-11 rounded-xl text-ink-soft hover:bg-pink-soft/60 hover:text-ink transition-colors shrink-0"
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </Card>
              </li>
            )
          })}
        </ol>
      )}

      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-ink-soft">{t('activity.privacy')}</p>
        {records.length > 0 && (
          <Button variant="danger" onClick={() => setConfirmClear(true)}>
            <Trash2 size={18} aria-hidden="true" />
            {t('activity.clear')}
          </Button>
        )}
      </div>

      {confirmClear && (
        <div role="dialog" aria-modal="true" aria-labelledby="clear-confirm-title" className="fixed inset-0 z-50 grid place-items-center p-4">
          <button type="button" aria-label={t('common.close')} className="absolute inset-0 bg-ink/30 backdrop-blur-sm" onClick={() => setConfirmClear(false)} />
          <div className="relative card-surface bg-white p-6 max-w-md w-full">
            <h3 id="clear-confirm-title" className="text-lg font-bold text-ink">
              {t('activity.clearConfirmTitle')}
            </h3>
            <p className="mt-2 text-ink-soft leading-relaxed">{t('activity.clearConfirmBody')}</p>
            <div className="mt-5 flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirmClear(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" onClick={handleClear}>
                {t('activity.clearConfirmOk')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
