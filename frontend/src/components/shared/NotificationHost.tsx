import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import notificationService from '@/services/notificationService'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { categoryVisual } from '@/components/shared/SoundDetectionCard'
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

  const fullscreen =
    notification !== null && (notification.fullscreen === true || settings.notificationStyle === 'fullscreen')

  useEffect(() => {
    if (!notification) return
    // Full-screen alerts (per-notification flag or global setting) require
    // explicit dismissal; banners auto-dismiss after 8 s.
    if (fullscreen) {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') notificationService.dismiss()
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }
    const timer = setTimeout(() => notificationService.dismiss(), 8000)
    return () => clearTimeout(timer)
  }, [notification, fullscreen])

  if (!notification) return null

  const SoundIcon = notification.moduleId === 'hear-home' ? categoryVisual(notification.title).icon : null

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
        {fullscreen && SoundIcon && (
          <span aria-hidden="true" className="grid place-items-center w-20 h-20 rounded-3xl bg-lavender-soft">
            <SoundIcon size={40} className="text-purple-deep" />
          </span>
        )}
        <div className={cn('min-w-0', fullscreen && 'w-full')}>
          <p className={cn('font-bold text-ink', fullscreen ? 'text-3xl capitalize' : 'text-lg')}>
            {notification.title}
          </p>
          {notification.body && (
            <p className={cn('mt-1', fullscreen ? 'text-xl text-ink' : 'text-ink-soft')}>{notification.body}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => notificationService.dismiss()}
          aria-label={t('notifications.dismiss')}
          className={cn(
            'grid place-items-center w-11 h-11 rounded-xl hover:bg-surface transition-colors shrink-0',
            fullscreen ? 'mt-2 mx-auto' : 'ml-auto',
          )}
        >
          <X size={fullscreen ? 24 : 20} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
