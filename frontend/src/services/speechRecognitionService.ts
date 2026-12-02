/**
 * Speech recognition service — PHASE 3.
 * Web Speech API types are not in lib.dom; declared here.
 * Not implemented in Phase 1: this stub exists so modules can code against
 * a stable interface and clearly report unavailability.
 */

export interface SpeechRecognitionAlternative {
  transcript: string
  confidence: number
}
export interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  0: SpeechRecognitionAlternative
}
export interface SpeechRecognitionEventLike {
  resultIndex: number
  results: { length: number } & Record<number, SpeechRecognitionResultLike>
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Phase 1: browser support detection only — no recognition is performed. */
export default {
  isSupported(): boolean {
    return getSpeechRecognitionCtor() !== null
  },
  /** Available later in Phase 3. */
  available: false,
} as const
