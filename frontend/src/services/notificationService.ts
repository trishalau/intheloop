/**
 * Notification service — visual-first (never audio-only).
 * Supports in-app banners, full-screen alerts, vibration and history.
 */

import type { AppNotification } from '@/types'
import { uid, vibrate } from '@/utils/helpers'
import notificationPreferences from './notificationPreferences'

type NotificationListener = (notification: AppNotification | null) => void

const notificationService = {
  active: null as AppNotification | null,
  history: [] as AppNotification[],
  listeners: new Set<NotificationListener>(),
  historyListeners: new Set<() => void>(),
  vibrationEnabled: true,

  /** Show a notification (banner or full-screen depending on preference). */
  notify(input: {
    title: string
    body?: string
    moduleId?: AppNotification['moduleId']
    tone?: AppNotification['tone']
    vibrate?: boolean
  }): AppNotification {
    const notification: AppNotification = {
      id: uid(),
      title: input.title,
      body: input.body,
      moduleId: input.moduleId,
      tone: input.tone ?? 'info',
      timestamp: new Date().toISOString(),
    }
    this.active = notification
    this.history = [notification, ...this.history].slice(0, 100)
    if ((input.vibrate ?? true) && this.vibrationEnabled) vibrate()
    this.listeners.forEach((l) => l(notification))
    this.historyListeners.forEach((l) => l())
    return notification
  },

  dismiss() {
    this.active = null
    this.listeners.forEach((l) => l(null))
  },

  getHistory(): AppNotification[] {
    return this.history
  },

  clearHistory() {
    this.history = []
    this.historyListeners.forEach((l) => l())
  },

  subscribe(listener: NotificationListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  },

  subscribeHistory(listener: () => void): () => void {
    this.historyListeners.add(listener)
    return () => this.historyListeners.delete(listener)
  },

  setVibrationEnabled(enabled: boolean) {
    this.vibrationEnabled = enabled && notificationPreferences.isVibrationSupported()
  },
}

export default notificationService
