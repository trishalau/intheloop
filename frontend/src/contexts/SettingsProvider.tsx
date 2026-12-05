import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import notificationService from '@/services/notificationService'
import storageService from '@/services/storageService'
import { DEFAULT_SETTINGS, type UserSettings } from '@/types'
import { SettingsContext, type SettingsContextValue } from './SettingsContext'

const STORAGE_KEY = 'settings'

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<UserSettings>(() => {
    const storedSettings = storageService.get<Partial<UserSettings>>(STORAGE_KEY, {})
    const mergedSettings = { ...DEFAULT_SETTINGS, ...storedSettings }
    // Migrate the removed English (Malaysia) choice to the remaining English locale.
    if (mergedSettings.speechLanguage === 'en-MY') mergedSettings.speechLanguage = 'en-US'
    return mergedSettings
  })

  useEffect(() => {
    storageService.set(STORAGE_KEY, settings)
  }, [settings])

  // Reflect accessibility preferences onto <html> so they apply app-wide
  // (including to non-React bits like focus outlines and scrollbars).
  useEffect(() => {
    const root = document.documentElement
    root.dataset.textSize = settings.textSize
    root.dataset.contrast = settings.highContrast ? 'high' : 'normal'
    root.dataset.reducedMotion = String(settings.reducedMotion)
    root.lang = settings.language
  }, [settings.textSize, settings.highContrast, settings.reducedMotion, settings.language])

  useEffect(() => {
    notificationService.setVibrationEnabled(settings.vibrationEnabled)
  }, [settings.vibrationEnabled])

  const update = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }, [])

  const reset = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS })
  }, [])

  const value = useMemo<SettingsContextValue>(() => ({ settings, update, reset }), [settings, update, reset])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}
