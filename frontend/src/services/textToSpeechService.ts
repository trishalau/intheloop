/**
 * Text-to-speech service built on the Web Speech Synthesis API.
 * Gracefully degrades on unsupported browsers.
 */

export interface TtsVoiceInfo {
  uri: string
  name: string
  lang: string
  localService: boolean
}

export interface TtsOptions {
  lang?: string
  voiceURI?: string | null
  rate?: number
  pitch?: number
}

const textToSpeechService = {
  listeners: new Set<() => void>(),
  speaking: false,

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window
  },

  isSpeaking(): boolean {
    return this.speaking
  },

  notify() {
    this.listeners.forEach((l) => l())
  },

  /** Subscribe to speaking-status changes. */
  onStatusChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  },

  /** Voices can load asynchronously; call this and re-render when it fires. */
  onVoicesChanged(listener: () => void): () => void {
    if (!this.isSupported()) return () => undefined
    window.speechSynthesis.addEventListener('voiceschanged', listener)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', listener)
  },

  getVoices(): TtsVoiceInfo[] {
    if (!this.isSupported()) return []
    return window.speechSynthesis.getVoices().map((v) => ({
      uri: v.voiceURI,
      name: v.name,
      lang: v.lang,
      localService: v.localService,
    }))
  },

  /** Voices matching a BCP47 language prefix (e.g. "en" matches "en-US"). */
  getVoicesForLanguage(lang: string): TtsVoiceInfo[] {
    const prefix = lang.split('-')[0].toLowerCase()
    return this.getVoices().filter((v) => v.lang.toLowerCase().startsWith(prefix))
  },

  /** Speak text. Resolves when speech ends (or immediately when unsupported). */
  speak(text: string, options: TtsOptions = {}): Promise<'spoken' | 'unsupported'> {
    if (!this.isSupported() || !text.trim()) {
      // Unsupported browser: still surface feedback via the caller's fallback.
      return Promise.resolve('unsupported')
    }
    return new Promise((resolve, reject) => {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = options.lang ?? 'en-US'
      utterance.rate = options.rate ?? 1
      utterance.pitch = options.pitch ?? 1

      const voices = window.speechSynthesis.getVoices()
      const chosen =
        (options.voiceURI && voices.find((v) => v.voiceURI === options.voiceURI)) ||
        voices.find((v) => v.lang === utterance.lang) ||
        voices.find((v) => v.lang.split('-')[0] === utterance.lang.split('-')[0])
      if (chosen) utterance.voice = chosen

      utterance.onstart = () => {
        this.speaking = true
        this.notify()
      }
      utterance.onend = () => {
        this.speaking = false
        this.notify()
        resolve('spoken')
      }
      utterance.onerror = () => {
        this.speaking = false
        this.notify()
        reject(new Error('tts-failed'))
      }

      window.speechSynthesis.speak(utterance)
    })
  },

  stop() {
    if (this.isSupported()) {
      window.speechSynthesis.cancel()
    }
    this.speaking = false
    this.notify()
  },
}

export default textToSpeechService
