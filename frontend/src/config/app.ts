/** Brand and application-wide constants — single source of truth. */

export const APP_NAME = 'InTheLoop'
export const APP_WORDMARK = 'intheloop.'
export const APP_TAGLINE = 'Everyone deserves to be in the loop.'
export const APP_MISSION =
  'Making sound visible, conversations inclusive and communication accessible.'
export const APP_TAGLINE_SUPPORT =
  'Understand your surroundings, join conversations and communicate your way.'

/** Supported interface languages. */
export const INTERFACE_LANGUAGES = [
  { code: 'en', label: 'English', bcp47: 'en' },
  { code: 'ms', label: 'Bahasa Melayu', bcp47: 'ms' },
  { code: 'zh', label: '中文', bcp47: 'zh' },
] as const

export type LanguageCode = (typeof INTERFACE_LANGUAGES)[number]['code']

/** Recognition locales offered by TalkTogether and speech settings. */
export const SPEECH_RECOGNITION_LANGUAGES = [
  { label: 'English (Malaysia)', bcp47: 'en-MY' },
  { label: 'English (US)', bcp47: 'en-US' },
  { label: 'Bahasa Melayu (Malaysia)', bcp47: 'ms-MY' },
  { label: 'Mandarin Chinese (Mainland China)', bcp47: 'zh-CN' },
  { label: 'Cantonese (Hong Kong)', bcp47: 'yue-Hant-HK' },
] as const

/** Speech recognition / TTS target languages (may differ from UI language). */
export const SPEECH_LANGUAGES = [
  { code: 'en', label: 'English', bcp47: 'en-US' },
  { code: 'ms', label: 'Bahasa Melayu', bcp47: 'ms-MY' },
  { code: 'zh', label: 'Mandarin (中文)', bcp47: 'zh-CN' },
] as const
