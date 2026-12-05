import { MIX_LANGUAGE_CODE } from '@/services/speechRecognitionService'

export type TranscriptLanguage = 'en' | 'ms' | 'zh' | 'yue' | 'unknown'

const MALAY_WORDS = new Set([
  'saya', 'awak', 'anda', 'kami', 'kita', 'mereka', 'ini', 'itu', 'yang', 'dengan', 'untuk',
  'tidak', 'tak', 'bukan', 'boleh', 'nak', 'mahu', 'sudah', 'belum', 'sebab', 'kerana', 'macam',
  'sangat', 'dia', 'ada', 'akan', 'jangan', 'sila', 'apa', 'kenapa', 'mana', 'bila', 'berapa',
  'bagaimana', 'terima', 'kasih', 'selamat', 'makan', 'pergi', 'datang', 'cakap', 'buat',
])

const ENGLISH_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'you', 'we', 'they', 'he', 'she', 'it', 'what', 'when',
  'where', 'why', 'how', 'and', 'but', 'because', 'with', 'for', 'from', 'to', 'of', 'in', 'on',
  'can', 'could', 'would', 'should', 'hello', 'hi', 'thank', 'thanks', 'please', 'have', 'has',
  'had', 'will', 'want', 'need', 'this', 'that', 'there', 'here', 'my', 'your', 'not', 'do', 'does',
])

/**
 * Gemini Live returns transcript text without a detected-language field.
 * Use the selected locale when available, then script/word cues for Mix.
 * Unknown Latin text is treated as English when the app language is English
 * to avoid offering an English-to-English action for ordinary English speech.
 */
export function inferTranscriptLanguage(text: string, selectedLocale: string): TranscriptLanguage {
  if (selectedLocale !== MIX_LANGUAGE_CODE) {
    if (selectedLocale.startsWith('en')) return 'en'
    if (selectedLocale.startsWith('ms')) return 'ms'
    if (selectedLocale.startsWith('yue')) return 'yue'
    if (selectedLocale.startsWith('zh')) return 'zh'
  }

  if (/[㐀-䶿一-鿿]/u.test(text)) {
    return /[係嘅唔佢冇咩喺啱]/u.test(text) ? 'yue' : 'zh'
  }

  const words = text.toLocaleLowerCase().match(/[a-z']+/g) ?? []
  if (words.some((word) => MALAY_WORDS.has(word))) return 'ms'
  if (words.some((word) => ENGLISH_WORDS.has(word))) return 'en'
  return 'unknown'
}
