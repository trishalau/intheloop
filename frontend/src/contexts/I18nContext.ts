import { createContext, useContext } from 'react'
import type { LanguageCode } from '@/types'

/** A nested-lookup t(): t('dashboard.heroTitle'). Returns the key on miss. */
export type TranslateFn = (key: string) => string

export interface I18nContextValue {
  language: LanguageCode
  setLanguage: (lang: LanguageCode) => void
  t: TranslateFn
}

export const I18nContext = createContext<I18nContextValue | null>(null)

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used within I18nProvider')
  return ctx
}
