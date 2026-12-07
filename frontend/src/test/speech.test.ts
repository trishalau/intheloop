import { describe, expect, it } from 'vitest'
import speechRecognitionService, { RECOGNITION_LANGUAGES } from '@/services/speechRecognitionService'
import { toSimplifiedChinese } from '@/utils/chineseScript'
import { findHighlights, findImportantInfo, isQuestion, renderHighlighted } from '@/utils/highlighting'

describe('speech recognition service', () => {
  it('reports unsupported in jsdom (no Web Speech API)', () => {
    expect(typeof (window as { SpeechRecognition?: unknown }).SpeechRecognition).not.toBe('function')
    expect(speechRecognitionService.isSupported()).toBe(false)
  })

  it('exposes the supported recognition languages', () => {
    expect(RECOGNITION_LANGUAGES.map((l) => l.code)).toEqual(['en-US', 'ms-MY', 'zh-CN', 'yue-Hant-HK'])
  })

  it('validates language support', () => {
    expect(speechRecognitionService.isLanguageSupported('ms-MY')).toBe(true)
    expect(speechRecognitionService.isLanguageSupported('fr-FR')).toBe(false)
  })

  it('start() refuses politely when unsupported', async () => {
    const ok = await speechRecognitionService.start('en-US')
    expect(ok).toBe(false)
    expect(speechRecognitionService.status).toBe('unsupported')
  })

  it('stop() is safe when nothing is running', () => {
    expect(() => speechRecognitionService.stop()).not.toThrow()
    expect(speechRecognitionService.status).toBe('idle')
  })
})

describe('Chinese transcript script normalization', () => {
  it('converts traditional Mandarin and Cantonese captions to simplified characters', () => {
    expect(toSimplifiedChinese('你好嗎？我係香港人，聽日見。')).toBe('你好吗？我系香港人，听日见。')
  })

  it('leaves non-Chinese text and already simplified captions unchanged', () => {
    expect(toSimplifiedChinese('Hello, makan!')).toBe('Hello, makan!')
    expect(toSimplifiedChinese('你好吗？')).toBe('你好吗？')
  })
})

describe('question detection', () => {
  it('detects English question punctuation', () => {
    expect(isQuestion('What time is it?')).toBe(true)
  })

  it('detects English question starters without punctuation', () => {
    expect(isQuestion('what time is it')).toBe(true)
    expect(isQuestion('could you help me')).toBe(true)
  })

  it('detects Malay question words', () => {
    expect(isQuestion('berapa harga ini')).toBe(true)
  })

  it('detects Mandarin question particles', () => {
    expect(isQuestion('你要去哪里')).toBe(true)
    expect(isQuestion('这是你的吗')).toBe(true)
  })

  it('does not flag statements', () => {
    expect(isQuestion('We will leave tomorrow')).toBe(false)
    expect(isQuestion('The meeting is at 3')).toBe(false)
  })
})

describe('keyword highlighting', () => {
  it('matches configured names case-insensitively with word boundaries', () => {
    const hits = findHighlights('Did Sarah say anything to sarah about Ali?', ['Sarah', 'Ali'], false)
    const keywordHits = hits.filter((h) => h.kind === 'keyword')
    expect(keywordHits.length).toBe(3) // Sarah, sarah, Ali
  })

  it('does not match inside words', () => {
    const hits = findHighlights('Sarahsson is a surname', ['Sarah'], false)
    expect(hits.filter((h) => h.kind === 'keyword').length).toBe(0)
  })

  it('matches CJK keywords as substrings', () => {
    const hits = findHighlights('小明明天要去学校', ['小明'], false)
    expect(hits.filter((h) => h.kind === 'keyword').length).toBe(1)
  })

  it('ignores empty keywords', () => {
    expect(findHighlights('hello', ['', '  '], false)).toEqual([])
  })
})

describe('important information extraction', () => {
  it('finds times', () => {
    const hits = findImportantInfo('Let us leave at 8:30 am')
    expect(hits.some((h) => h.kind === 'time')).toBe(true)
  })

  it('finds dates by keyword', () => {
    const hits = findImportantInfo('We could go tomorrow or on Saturday')
    expect(hits.filter((h) => h.kind === 'date').length).toBe(2)
  })

  it('finds digit dates', () => {
    const hits = findImportantInfo('The appointment is on 12/03')
    expect(hits.some((h) => h.kind === 'date')).toBe(true)
  })

  it('finds Malaysian phone numbers', () => {
    const hits = findImportantInfo('Call me at 012-345 6789')
    expect(hits.some((h) => h.kind === 'phone')).toBe(true)
  })

  it('returns nothing for plain text', () => {
    expect(findImportantInfo('Just an ordinary sentence')).toEqual([])
  })
})

describe('renderHighlighted', () => {
  it('splits text around matches', () => {
    // 'Sarah' (keyword) and 'tomorrow' (date keyword) both highlight.
    const parts = renderHighlighted('See Sarah tomorrow', findHighlights('See Sarah tomorrow', ['Sarah'], false))
    expect(parts.length).toBe(4)
    expect(parts[1]).toEqual({ text: 'Sarah', kind: 'keyword' })
    expect(parts[3]).toEqual({ text: 'tomorrow', kind: 'date' })
  })

  it('returns single part when no highlights', () => {
    expect(renderHighlighted('plain', [])).toEqual([{ text: 'plain' }])
  })
})

describe('mixed-language mode', () => {
  it('exposes five language choices including mix', async () => {
    const { LANGUAGE_CHOICES, MIX_LANGUAGE_CODE } = await import('@/services/speechRecognitionService')
    const codes = LANGUAGE_CHOICES.map((l) => l.code)
    expect(codes).toEqual(['en-US', 'ms-MY', 'zh-CN', 'yue-Hant-HK', 'mix'])
    expect(MIX_LANGUAGE_CODE).toBe('mix')
  })

  it('mix mode routes to the live transcription provider or refuses honestly', async () => {
    const svc = (await import('@/services/speechRecognitionService')).default
    expect(svc.sessionLanguage).not.toBe('mix')
    const ok = svc.setLanguage('mix')
    if (svc.isSupportedForLanguage('mix')) {
      expect(ok).toBe(true)
      expect(svc.sessionLanguage).toBe('mix')
      svc.setLanguage('en-US')
    } else {
      // jsdom: live provider unsupported — must refuse, never fake it.
      expect(ok).toBe(false)
    }
  })
})
