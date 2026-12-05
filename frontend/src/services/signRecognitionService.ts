/**
 * Sign recognition service (SignBridge, Phase 4).
 *
 * Record & Translate uses the backend Gemini proxy. The API key remains
 * server-side. Live A–Z and personal-sign recognition use LocalAslSession.
 *
 * - Record & Translate: local keyframe sampling → one Gemini multimodal request.
 * No recognition results are ever simulated.
 */

import { api } from './api'

export type AslProviderId = 'gemini'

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
  gemini_live?: boolean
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
}

const MAX_SAMPLED_FRAMES = 16
const MAX_FRAME_WIDTH = 480

/** Decode a local recording and send only a small set of compressed stills. */
async function sampleSigningFrames(blob: Blob): Promise<string[]> {
  const objectUrl = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  video.playsInline = true

  try {
    const metadata = new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve()
      video.onerror = () => reject(new Error('Could not read the recorded video.'))
    })
    video.src = objectUrl
    await metadata
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error('The recording has no readable video frames.')
    }

    const canvas = document.createElement('canvas')
    const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth)
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Could not prepare the signing frames.')

    const count = Math.min(MAX_SAMPLED_FRAMES, Math.max(1, Math.ceil(video.duration * 2)))
    const frames: string[] = []
    for (let index = 0; index < count; index += 1) {
      // Spread samples across the whole recording, avoiding the final frame
      // where seeking can fail in some browsers.
      const time = count === 1 ? 0 : (video.duration * index) / count
      if (Math.abs(video.currentTime - time) > 0.01) {
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => reject(new Error('Could not read the recorded video.')), 4000)
          video.onseeked = () => {
            window.clearTimeout(timeout)
            resolve()
          }
          video.currentTime = time
        })
      } else if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => reject(new Error('Could not read the recorded video.')), 4000)
          video.onloadeddata = () => {
            window.clearTimeout(timeout)
            resolve()
          }
        })
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      frames.push(canvas.toDataURL('image/jpeg', 0.52).slice('data:image/jpeg;base64,'.length))
    }
    return frames
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(objectUrl)
  }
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
        this.setStatus('unavailable', caps.error ?? 'Gemini ASL recognition is not configured on the server.')
      }
      return caps
    } catch {
      this.capabilities = null
      this.setStatus('unavailable', 'Could not reach the intheloop. service.')
      return null
    }
  },

  /** The webcam demo sends sampled frames; it is not a continuous video stream. */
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
    const frames = await sampleSigningFrames(blob)
    const response = await api.post<RecogniseVideoResponse>(
      '/api/signs/recognise-frames',
      { frames },
      undefined,
      75_000,
    )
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
