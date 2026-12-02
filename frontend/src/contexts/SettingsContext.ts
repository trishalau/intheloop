import { createContext, useContext } from 'react'
import type { UserSettings } from '@/types'

export interface SettingsContextValue {
  settings: UserSettings
  update: (patch: Partial<UserSettings>) => void
  reset: () => void
}

export const SettingsContext = createContext<SettingsContextValue | null>(null)

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider')
  return ctx
}
