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
  cancelActive: null as (() => void) | null,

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

  /** Speak text and resolve when it ends, is cancelled, or is unsupported. */
  speak(text: string, options: TtsOptions = {}): Promise<'spoken' | 'unsupported' | 'cancelled'> {
    if (!this.isSupported() || !text.trim()) {
      // Unsupported browser: still surface feedback via the caller's fallback.
      return Promise.resolve('unsupported')
    }
    // Replace only an active utterance. Calling cancel() before every new
    // utterance can make some browsers drop the new utterance as well.
    if (this.cancelActive) this.stop()

    return new Promise((resolve, reject) => {
      let settled = false
      const finish = (result: 'spoken' | 'cancelled') => {
        if (settled) return
        settled = true
        this.cancelActive = null
        this.speaking = false
        this.notify()
        resolve(result)
      }
      const fail = (error: unknown) => {
        if (settled) return
        settled = true
        this.cancelActive = null
        this.speaking = false
        this.notify()
        reject(error instanceof Error ? error : new Error('tts-failed'))
      }

      this.cancelActive = () => finish('cancelled')
      try {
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
          if (settled) return
          this.speaking = true
          this.notify()
        }
        utterance.onend = () => finish('spoken')
        utterance.onerror = () => fail(new Error('tts-failed'))

        window.speechSynthesis.speak(utterance)
      } catch (error) {
        fail(error)
      }
    })
  },

  stop() {
    const cancelActive = this.cancelActive
    this.cancelActive = null
    cancelActive?.()
    if (this.isSupported()) {
      window.speechSynthesis.cancel()
    }
    this.speaking = false
    this.notify()
  },
}

export default textToSpeechService
