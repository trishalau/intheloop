import type { ModuleId } from '@/config/modules'
import type { LanguageCode } from '@/config/app'

export type { ModuleId, LanguageCode }

/** Accessibility text-size preference. */
export type TextSize = 'standard' | 'large' | 'xlarge'

export type ContrastMode = 'normal' | 'high'

export type NotificationStyle = 'banner' | 'fullscreen'

/** Persisted, non-sensitive user preferences. */
export interface UserSettings {
  language: LanguageCode
  textSize: TextSize
  highContrast: boolean
  reducedMotion: boolean
  speechLanguage: string // BCP47 for speech recognition
  ttsLanguage: string // BCP47 for text-to-speech
  ttsVoiceURI: string | null
  ttsRate: number
  notificationStyle: NotificationStyle
  vibrationEnabled: boolean
}

export const DEFAULT_SETTINGS: UserSettings = {
  language: 'en',
  textSize: 'standard',
  highContrast: false,
  reducedMotion: false,
  speechLanguage: 'en-US',
  ttsLanguage: 'en-US',
  ttsVoiceURI: null,
  ttsRate: 1,
  notificationStyle: 'banner',
  vibrationEnabled: true,
}

/** Microphone / camera permission state as surfaced in the UI. */
export type PermissionStatus = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported'

/** Unified activity record (see §15). */
export interface ActivityRecord {
  id: string
  moduleId: ModuleId | 'general'
  activityType: string
  title: string
  description: string
  timestamp: string // ISO 8601
  metadata?: Record<string, string | number | boolean>
}

/** In-app visual notification. */
export interface AppNotification {
  id: string
  title: string
  body?: string
  moduleId?: ModuleId
  tone: 'info' | 'success' | 'alert'
  /** Request full-screen presentation (per-category priority, e.g. HearHome). */
  fullscreen?: boolean
  timestamp: string
}

/** Backend health / capabilities payload. */
export interface BackendHealth {
  status: string
  environment: string
  version: string
  time: string
}

export interface BackendCapabilities {
  gemini: boolean
  database: boolean
  features: Record<string, boolean>
}

/** Result wrapper used by shared services. */
export interface ServiceResult<T> {
  ok: boolean
  value?: T
  error?: string
}
