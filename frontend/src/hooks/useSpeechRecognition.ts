/**
 * React hook wrapping the shared speech recognition engine.
 * Owns transcript state, interim text, session duration, and cleanup.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import speechRecognitionService, {
  type SpeechStatus,
  type TranscriptSegment,
} from '@/services/speechRecognitionService'

interface SpeechRecognitionOptions {
  /** Optional display normalization for recognized speech; typed text is unchanged. */
  normalizeSpeechText?: (text: string) => string
}

export function useSpeechRecognition({ normalizeSpeechText }: SpeechRecognitionOptions = {}) {
  const [status, setStatus] = useState<SpeechStatus>(speechRecognitionService.status)
  const [segments, setSegments] = useState<TranscriptSegment[]>([])
  const [interim, setInterim] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [lastError, setLastError] = useState<string | null>(speechRecognitionService.lastError)
  const startRef = useRef<number>(0)

  useEffect(() => {
    const unsubStatus = speechRecognitionService.onStatus((s) => {
      setStatus(s)
      setLastError(speechRecognitionService.lastError)
    })
    const unsubSegment = speechRecognitionService.onSegment((segment) => {
      const normalizedSegment = segment.source === 'speech' && normalizeSpeechText
        ? { ...segment, text: normalizeSpeechText(segment.text) }
        : segment
      setSegments((prev) => [...prev, normalizedSegment])
    })
    const unsubInterim = speechRecognitionService.onInterim((text) => {
      const normalizedText = normalizeSpeechText ? normalizeSpeechText(text) : text
      setInterim(normalizedText)
      if (normalizedText) startRef.current = startRef.current || Date.now()
    })
    return () => {
      unsubStatus()
      unsubSegment()
      unsubInterim()
    }
  }, [normalizeSpeechText])

  // Session duration timer.
  useEffect(() => {
    const s = speechRecognitionService.status
    if (s !== 'listening' && s !== 'starting' && s !== 'paused') return
    const started = Date.now() - elapsed * 1000
    const timer = setInterval(() => setElapsed((Date.now() - started) / 1000), 1000)
    return () => clearInterval(timer)
  }, [status]) // eslint-disable-line react-hooks/exhaustive-deps

  // Release everything when leaving the module.
  useEffect(() => {
    return () => {
      speechRecognitionService.stop()
    }
  }, [])

  const start = useCallback((language: string) => speechRecognitionService.start(language), [])
  const pause = useCallback(() => speechRecognitionService.pause(), [])
  const resume = useCallback(() => speechRecognitionService.resume(), [])
  const stop = useCallback(() => {
    speechRecognitionService.stop()
    setElapsed(0)
  }, [])
  const setLanguage = useCallback((lang: string) => speechRecognitionService.setLanguage(lang), [])

  /** Append a typed message as a transcript segment (user participation). */
  const addTypedSegment = useCallback((text: string, speaker = 'you') => {
    const segment: TranscriptSegment = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `typed-${Date.now()}`,
      text,
      timestamp: new Date().toISOString(),
      startTimeMs: speechRecognitionService.elapsedMs,
      speaker,
      isFinal: true,
      source: 'typed',
    }
    setSegments((prev) => [...prev, segment])
    return segment
  }, [])

  const assignSpeaker = useCallback((id: string, speaker: string | undefined) => {
    setSegments((prev) => prev.map((segment) => (segment.id === id ? { ...segment, speaker } : segment)))
  }, [])

  const resetSegments = useCallback(() => setSegments([]), [])

  return {
    status,
    segments,
    interim,
    elapsed,
    lastError,
    supported: speechRecognitionService.isSupported(),
    supportsLanguage: (language: string) => speechRecognitionService.isSupportedForLanguage(language),
    start,
    pause,
    resume,
    stop,
    setLanguage,
    addTypedSegment,
    assignSpeaker,
    resetSegments,
  }
}
