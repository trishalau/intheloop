/**
 * Sign recognition service (SignBridge, Phase 4).
 *
 * ASL-to-text recognition runs through OUR backend proxy
 * (POST /api/signs/recognise), which holds the Sign-Speak API key
 * server-side and forwards recorded video. Two modes:
 *
 * - Record & Translate: MediaRecorder video clip → backend → provider.
 *   Fully implemented; available whenever the backend has credentials.
 * - Live Signing: NOT implemented — Sign-Speak's WebSocket streaming
 *   requires a client-side key path we deliberately avoid. Reported
 *   honestly as unavailable.
 *
 * No recognition results are ever simulated.
 */

import { api } from './api'

export type AslProviderId = 'sign-speak' | 'sensifai' | 'local'

export interface AslRecognitionResult {
  /** Final, committed text for this recognition segment. */
  text: string
  /** Provider confidence when genuinely supplied (log-prob — raw value). */
  confidence?: number
  /** Timestamp (ISO 8601). */
  timestamp: string
  /** Whether this is an interim (unstable) result. */
  interim: boolean
}

export type AslProviderStatus = 'unavailable' | 'ready' | 'active' | 'error'

export interface AslCapabilities {
  available: boolean
  provider: string
  model: string
  modes: { recorded_video: boolean; live_streaming: boolean }
  error: string | null
}

export interface RecogniseVideoResponse {
  provider: string
  model: string
  segments: {
    text: string
    startTimeSec: number | null
    endTimeSec: number | null
    confidence: number | null
    finished: boolean
  }[]
  feedbackId?: string
}

type ResultListener = (result: AslRecognitionResult) => void
type StatusListener = (status: AslProviderStatus) => void

const signRecognitionService = {
  status: 'unavailable' as AslProviderStatus,
  capabilities: null as AslCapabilities | null,
  unavailableReason: 'ASL recognition availability has not been checked yet.',
  resultListeners: new Set<ResultListener>(),
  statusListeners: new Set<StatusListener>(),

  onResult(listener: ResultListener): () => void {
    this.resultListeners.add(listener)
    return () => this.resultListeners.delete(listener)
  },

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener)
    listener(this.status)
    return () => this.statusListeners.delete(listener)
  },

  setStatus(s: AslProviderStatus, reason?: string) {
    this.status = s
    if (reason !== undefined) this.unavailableReason = reason
    this.statusListeners.forEach((l) => l(s))
  },

  /** Probe the backend for actual provider availability (honest). */
  async checkAvailability(): Promise<AslCapabilities | null> {
    try {
      const caps = await api.get<AslCapabilities>('/api/signs/capabilities')
      this.capabilities = caps
      if (caps.available) {
        this.setStatus('ready', undefined)
      } else {
        this.setStatus('unavailable', caps.error ?? 'ASL recognition is not configured on the server.')
      }
      return caps
    } catch {
      this.capabilities = null
      this.setStatus('unavailable', 'Could not reach the intheloop. service.')
      return null
    }
  },

  /** Live streaming recognition — not implemented (honest). */
  isLiveStreamingAvailable(): boolean {
    return this.capabilities?.modes?.live_streaming === true
  },

  /**
   * Recognise a recorded signing video. The blob comes from MediaRecorder
   * (webm) or a user upload. Returns the recognised segments; throws with
   * a user-friendly message on failure.
   */
  async recogniseVideo(blob: Blob): Promise<AslRecognitionResult[]> {
    if (this.status !== 'ready' && this.status !== 'active') {
      throw new Error(this.unavailableReason)
    }
    const response = await api.uploadFile<RecogniseVideoResponse>('/api/signs/recognise', blob, undefined, 'signing.webm')
    const results: AslRecognitionResult[] = (response.segments ?? []).map((seg) => ({
      text: seg.text,
      confidence: seg.confidence ?? undefined,
      timestamp: new Date().toISOString(),
      interim: false,
    }))
    results.forEach((r) => this.resultListeners.forEach((l) => l(r)))
    return results
  },

  reset() {
    this.resultListeners.clear()
  },
}

export default signRecognitionService
