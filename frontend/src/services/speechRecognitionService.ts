import { SPEECH_RECOGNITION_LANGUAGES } from '@/config/app'
import geminiLiveTranscriptionService from './geminiLiveTranscriptionService'

/**
 * Shared speech-to-text engine (Phase 3) — used by TalkTogether,
 * SpeakForMe (two-way mode) and later ClearVisit/QueueSense.
 *
 * Single-language sessions use the browser Web Speech API. Mix sessions use
 * Gemini Live Transcribe for automatic multilingual/code-switch recognition.
 *
 * Transcript segments are deduplicated: interim results update a rolling
 * buffer and only FINAL results append segments. Unexpected recognition
 * endings auto-restart while the user's session is active, EXCEPT when
 * the user paused/stopped (explicit user intent is never overridden).
 */

export interface TranscriptSegment {
  id: string
  text: string
  timestamp: string
  startTimeMs: number
  endTimeMs?: number
  language?: string
  speaker?: string
  confidence?: number
  isFinal: boolean
  source: 'speech' | 'typed'
}

export type SpeechStatus =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'paused'
  | 'error'
  | 'unsupported'
  | 'denied'
  | 'ended'

type SegmentListener = (segment: TranscriptSegment) => void
type InterimListener = (text: string) => void
type StatusListener = (status: SpeechStatus) => void

/* -- minimal Web Speech API typings (not in lib.dom) ---------------------- */

interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}
interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike
}
interface SpeechRecognitionEventLike {
  resultIndex: number
  results: { length: number } & Record<number, SpeechRecognitionResultLike>
}
interface SpeechRecognitionErrorEventLike {
  error: string
}
interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: SpeechRecognitionEventLike) => void) | null
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Recognition languages offered in the UI. */
export const RECOGNITION_LANGUAGES = [
  ...SPEECH_RECOGNITION_LANGUAGES.map(({ bcp47, label }) => ({ code: bcp47, label })),
]

const SUPPORTED_LANGS = new Set<string>(RECOGNITION_LANGUAGES.map((l) => l.code))

export const MIX_LANGUAGE_CODE = 'mix'

/** UI-facing language choices: single locales plus automatic multilingual mode. */
export const LANGUAGE_CHOICES = [
  ...RECOGNITION_LANGUAGES,
  { code: MIX_LANGUAGE_CODE, label: 'Mix (automatic)' },
] as const

interface SpeechRecognitionService {
  status: SpeechStatus
  language: string
  /** The user-selected session language; 'mix' uses Gemini auto-detection. */
  sessionLanguage: string
  liveProvider: typeof geminiLiveTranscriptionService | null
  recognition: null | SpeechRecognitionLike
  sessionActive: boolean
  autoRestart: boolean
  lastError: string | null
  lastFinalText: string
  startedAt: number
  segmentListeners: Set<SegmentListener>
  interimListeners: Set<InterimListener>
  statusListeners: Set<StatusListener>
  isSupported(): boolean
  isSupportedForLanguage(lang: string): boolean
  isLanguageSupported(lang: string): boolean
  onSegment(listener: SegmentListener): () => void
  onInterim(listener: InterimListener): () => void
  onStatus(listener: StatusListener): () => void
  setStatus(s: SpeechStatus): void
  requestMicrophone(): Promise<boolean>
  releaseMicrophone(): void
  start(language?: string): Promise<boolean>
  startEngine(): boolean
  pause(): void
  resume(): boolean
  stop(): void
  setLanguage(lang: string): boolean
  abortEngine(): void
  readonly elapsedMs: number
}

const speechRecognitionService: SpeechRecognitionService = {
  status: 'idle' as SpeechStatus,
  language: 'en-US',
  sessionLanguage: 'en-US',
  liveProvider: null,
  recognition: null,
  sessionActive: false, // user wants recognition running (not paused)
  autoRestart: false, // recover from unexpected onend while session active
  lastError: null as string | null,
  lastFinalText: '', // duplicate prevention across restarts
  startedAt: 0,

  segmentListeners: new Set<SegmentListener>(),
  interimListeners: new Set<InterimListener>(),
  statusListeners: new Set<StatusListener>(),

  // -- capability ---------------------------------------------------------

  isSupported(): boolean {
    return getRecognitionCtor() !== null
  },

  isSupportedForLanguage(lang: string): boolean {
    return lang === MIX_LANGUAGE_CODE ? geminiLiveTranscriptionService.isSupported() : this.isSupported()
  },

  /** True when the current language is a supported recognition language. */
  isLanguageSupported(lang: string): boolean {
    return SUPPORTED_LANGS.has(lang)
  },

  // -- subscriptions ------------------------------------------------------

  onSegment(listener: SegmentListener): () => void {
    this.segmentListeners.add(listener)
    return () => this.segmentListeners.delete(listener)
  },

  onInterim(listener: InterimListener): () => void {
    this.interimListeners.add(listener)
    return () => this.interimListeners.delete(listener)
  },

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener)
    listener(this.status)
    return () => this.statusListeners.delete(listener)
  },

  setStatus(s: SpeechStatus) {
    if (this.status === s) return
    this.status = s
    this.statusListeners.forEach((l) => l(s))
  },

  // -- microphone ---------------------------------------------------------

  /**
   * Request the microphone via the shared audio service so permission
   * handling and device ownership stay centralised. Speech mode enables
   * echo cancellation so text-to-speech output is not recognised back.
   */
  async requestMicrophone(): Promise<boolean> {
    const audioModule = await import('./audioService')
    try {
      await audioModule.default.acquire({ speechMode: true })
      return true
    } catch {
      this.setStatus(audioModule.default.state === 'denied' ? 'denied' : 'error')
      this.lastError = audioModule.default.state === 'denied' ? 'permission-denied' : 'microphone-unavailable'
      return false
    }
  },

  releaseMicrophone() {
    void import('./audioService').then((m) => m.default.release())
  },

  // -- session control ----------------------------------------------------

  /** Start recognition in the given language or Gemini auto-detect mode. */
  async start(language?: string): Promise<boolean> {
    const lang = language ?? this.sessionLanguage
    if (this.status === 'listening' || this.status === 'starting') return true
    this.lastError = null
    if (!this.isSupportedForLanguage(lang)) {
      this.setStatus('unsupported')
      return false
    }
    if (lang !== MIX_LANGUAGE_CODE && !this.isLanguageSupported(lang)) {
      this.lastError = `Language ${lang} not supported`
      this.setStatus('error')
      return false
    }
    this.sessionLanguage = lang
    this.language = lang === MIX_LANGUAGE_CODE ? 'auto' : lang

    if (lang === MIX_LANGUAGE_CODE) {
      this.sessionActive = true
      this.autoRestart = true
      this.startedAt = Date.now()
      const provider = geminiLiveTranscriptionService
      this.liveProvider = provider
      const started = await provider.start({
        onStatus: (status) => this.setStatus(status),
        onInterim: (text) => this.interimListeners.forEach((listener) => listener(text)),
        onFinal: (text) => {
          const cleanText = text.trim()
          if (!cleanText) return
          const segment: TranscriptSegment = {
            id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `seg-${Date.now()}`,
            text: cleanText,
            timestamp: new Date().toISOString(),
            startTimeMs: this.startedAt ? Date.now() - this.startedAt : 0,
            language: MIX_LANGUAGE_CODE,
            isFinal: true,
            source: 'speech',
          }
          this.segmentListeners.forEach((listener) => listener(segment))
        },
        onError: (reason) => {
          this.lastError = reason
          this.setStatus(reason === 'microphone-denied' || reason === 'permission-denied' ? 'denied' : 'error')
        },
      })
      if (!started) {
        this.sessionActive = false
        this.autoRestart = false
        this.liveProvider = null
      }
      return started
    }

    this.setStatus('starting')
    const micOk = await this.requestMicrophone()
    if (!micOk) return false

    this.sessionActive = true
    this.autoRestart = true
    this.startedAt = Date.now()
    return this.startEngine()
  },

  /** (Re)create the underlying recognition object and start it. */
  startEngine(): boolean {
    const Ctor = getRecognitionCtor()
    if (!Ctor) {
      this.setStatus('unsupported')
      return false
    }
    // Always build a fresh instance: a stopped recognition object cannot
    // be restarted reliably in Chrome.
    const recognition = new Ctor()
    recognition.lang = this.language
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    recognition.onstart = () => {
      this.setStatus('listening')
    }

    recognition.onresult = (event) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        const alternative = result[0]
        if (!alternative) continue
        if (result.isFinal) {
          const text = alternative.transcript.trim()
          if (!text) continue
          // Duplicate prevention: the engine sometimes re-emits the last
          // final result after an auto-restart.
          if (text === this.lastFinalText) continue
          this.lastFinalText = text
          const segment: TranscriptSegment = {
            id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `seg-${Date.now()}-${i}`,
            text,
            timestamp: new Date().toISOString(),
            startTimeMs: this.startedAt ? Date.now() - this.startedAt : 0,
            language: this.language,
            confidence: alternative.confidence > 0 ? Math.round(alternative.confidence * 1000) / 1000 : undefined,
            isFinal: true,
            source: 'speech',
          }
          this.segmentListeners.forEach((l) => l(segment))
        } else {
          interim += alternative.transcript
        }
      }
      this.interimListeners.forEach((l) => l(interim))
    }

    recognition.onerror = (event) => {
      const code = event.error
      this.lastError = code
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.sessionActive = false
        this.autoRestart = false
        this.setStatus('denied')
      } else if (code === 'no-speech' || code === 'aborted') {
        // benign — the onend restart logic recovers these
      } else if (code === 'network') {
        // keep the session; onend triggers recovery
        this.setStatus('error')
      } else {
        this.setStatus('error')
      }
    }

    recognition.onend = () => {
      // Auto-recovery: the engine ends itself after silence timeouts or
      // transient errors. Restart ONLY while the user's session is active
      // and they did not pause/stop (never override explicit user intent).
      if (this.sessionActive && this.autoRestart && this.status !== 'paused') {
        window.setTimeout(() => {
          if (this.sessionActive && this.autoRestart && this.status !== 'paused') {
            this.startEngine()
          }
        }, 300)
      } else if (!this.sessionActive) {
        this.setStatus('ended')
      }
    }

    this.recognition = recognition
    this.setStatus('starting')
    try {
      recognition.start()
      return true
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'start-failed'
      this.lastError = name === 'InvalidStateError' ? 'already-started' : name
      this.sessionActive = false
      this.autoRestart = false
      this.abortEngine()
      this.setStatus('error')
      return false
    }
  },

  /** Pause: user explicitly stops recognition but keeps the session. */
  pause() {
    if (this.status !== 'listening' && this.status !== 'starting') return
    this.autoRestart = false
    this.sessionActive = false
    if (this.liveProvider) {
      this.liveProvider.pause()
      this.setStatus('paused')
      return
    }
    this.abortEngine()
    this.setStatus('paused')
  },

  /** Resume from pause with the same language. */
  resume(): boolean {
    if (this.status !== 'paused') return false
    this.sessionActive = true
    this.autoRestart = true
    this.startedAt = this.startedAt || Date.now()
    if (this.liveProvider) {
      this.liveProvider.resume()
      return true
    }
    return this.startEngine()
  },

  /** Fully stop: recognition off, mic released, session closed. */
  stop() {
    this.sessionActive = false
    this.autoRestart = false
    const usedLiveProvider = this.liveProvider !== null
    this.liveProvider?.stop()
    this.liveProvider = null
    this.abortEngine()
    this.lastFinalText = ''
    this.startedAt = 0
    // Gemini Live already releases the shared stream as part of its teardown.
    if (!usedLiveProvider) this.releaseMicrophone()
    this.interimListeners.forEach((l) => l(''))
    this.setStatus('idle')
  },

  /** Switch recognition language mid-session, restarting with the new provider. */
  setLanguage(lang: string): boolean {
    if (!this.isSupportedForLanguage(lang)) return false
    if (lang !== MIX_LANGUAGE_CODE && !this.isLanguageSupported(lang)) return false
    if (lang === this.sessionLanguage) return true

    const shouldRestart = this.status === 'listening' || this.status === 'starting'
    if (this.liveProvider || lang === MIX_LANGUAGE_CODE) {
      this.stop()
      this.sessionLanguage = lang
      this.language = lang === MIX_LANGUAGE_CODE ? 'auto' : lang
      if (shouldRestart) void this.start(lang)
      return true
    }

    this.sessionLanguage = lang
    this.language = lang
    if (this.status === 'listening' && this.sessionActive) {
      this.abortEngine()
      return this.startEngine()
    }
    return true
  },

  abortEngine() {
    if (this.recognition) {
      try {
        this.recognition.onend = null // prevent auto-restart during teardown
        this.recognition.abort()
      } catch {
        /* already stopped */
      }
      this.recognition = null
    }
  },

  get elapsedMs(): number {
    return this.startedAt ? Date.now() - this.startedAt : 0
  },
}

export default speechRecognitionService

