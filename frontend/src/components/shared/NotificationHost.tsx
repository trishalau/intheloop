import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import notificationService from '@/services/notificationService'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import type { AppNotification } from '@/types'
import { cn } from '@/utils/helpers'

const TONE_STYLES = {
  info: 'bg-white border-lavender-soft',
  success: 'bg-white border-mint-soft',
  alert: 'bg-yellow-soft border-yellow-soft',
} as const

/**
 * Global visual notification host (banner or full-screen per preference).
 * Auto-dismisses banners after 8s; full-screen alerts require dismissal.
 */
export function NotificationHost() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const [notification, setNotification] = useState<AppNotification | null>(notificationService.active)

  useEffect(() => {
    const unsub = notificationService.subscribe(setNotification)
    return () => {
      unsub()
    }
  }, [])

  useEffect(() => {
    if (!notification) return
    if (settings.notificationStyle === 'banner') {
      const timer = setTimeout(() => notificationService.dismiss(), 8000)
      return () => clearTimeout(timer)
    }
  }, [notification, settings.notificationStyle])

  useEffect(() => {
    if (notification && settings.notificationStyle === 'fullscreen') {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') notificationService.dismiss()
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }
  }, [notification, settings.notificationStyle])

  if (!notification) return null

  const fullscreen = settings.notificationStyle === 'fullscreen'

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={cn(
        'z-50',
        fullscreen
          ? 'fixed inset-0 flex items-center justify-center bg-white/95 backdrop-blur p-6'
          : 'fixed top-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md',
      )}
    >
      <div
        className={cn(
          'card-surface p-5 flex items-start gap-3',
          fullscreen ? 'max-w-lg w-full text-center flex-col items-center' : '',
          TONE_STYLES[notification.tone],
        )}
      >
        {fullscreen && <span aria-hidden="true" className="h-4 w-4 rounded-full bg-purple-deep" />}
        <div className={cn('min-w-0', fullscreen && 'w-full')}>
          <p className="text-lg font-bold text-ink">{notification.title}</p>
          {notification.body && <p className="mt-1 text-ink-soft">{notification.body}</p>}
        </div>
        <button
          type="button"
          onClick={() => notificationService.dismiss()}
          aria-label={t('notifications.dismiss')}
          className="grid place-items-center w-11 h-11 rounded-xl hover:bg-surface transition-colors ml-auto shrink-0"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
