import { useCallback, useEffect, useMemo, type ReactNode } from 'react'
import en from '@/locales/en.json'
import ms from '@/locales/ms.json'
import zh from '@/locales/zh.json'
import { useSettings } from './SettingsContext'
import { I18nContext, type I18nContextValue, type TranslateFn } from './I18nContext'
import type { LanguageCode } from '@/types'

const RESOURCES: Record<LanguageCode, unknown> = { en, ms, zh }

function lookup(obj: unknown, key: string): string | undefined {
  let current: unknown = obj
  for (const part of key.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return typeof current === 'string' ? current : undefined
}

function createTranslate(language: LanguageCode): TranslateFn {
  return (key: string) => {
    const value = lookup(RESOURCES[language], key) ?? lookup(RESOURCES.en, key)
    if (value !== undefined) return value
    // Keep missing labels readable instead of exposing raw camelCase keys.
    const label = key.split('.').pop() ?? key
    return label
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/^./, (first) => first.toUpperCase())
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const { settings, update } = useSettings()
  const language = settings.language

  const setLanguage = useCallback(
    (lang: LanguageCode) => {
      update({ language: lang })
    },
    [update],
  )

  const t = useMemo(() => createTranslate(language), [language])

  useEffect(() => {
    document.title = `${t('app.name')} — ${t('app.tagline')}`
  }, [t])

  const value = useMemo<I18nContextValue>(() => ({ language, setLanguage, t }), [language, setLanguage, t])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
