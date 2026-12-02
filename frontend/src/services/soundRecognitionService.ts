/**
 * Environmental sound recognition service (HearHome, Phase 2).
 *
 * Real pipeline: microphone chunks (MediaRecorder) → backend YAMNet
 * inference → category mapping → confidence filtering → temporal
 * smoothing → duplicate suppression → notifications/history.
 *
 * Audio is sent to the backend for inference; raw audio is never stored.
 */

import { api } from './api'

export interface SoundCategory {
  category: string
  score: number
  hint: string
}

export interface ClassifyResponse {
  model: string
  available: boolean
  inference_ms: number
  sample_rate: number
  samples: number
  detected: SoundCategory[]
  top_labels: { label: string; score: number }[]
  min_score: number
}

export interface SoundEvent {
  id: string
  category: string
  label: string
  score: number
  hint: string
  timestamp: string
}

export type PipelineStatus =
  | 'idle'
  | 'requesting-mic'
  | 'model-loading'
  | 'listening'
  | 'paused'
  | 'mic-denied'
  | 'mic-unsupported'
  | 'model-unavailable'
  | 'network-error'
  | 'interrupted'

// ---------------------------------------------------------------------------
// Tunables (see docs/hearhome_model.md for the reasoning)
// ---------------------------------------------------------------------------

/** Chunk length sent to the backend. 1 s captures a full YAMNet window. */
const CHUNK_MS = 1000
/**
 * Temporal smoothing: category must win N consecutive chunks
 * (moving-average score ≥ threshold) before an event fires.
 * N=2 balances stability vs not missing brief knocks.
 */
const CONFIRM_WINDOW = 2
/** Moving-average threshold for confirmation. */
const CONFIRM_THRESHOLD = 0.35
/**
 * Duplicate suppression: per-category cooldown after an event.
 * Speech/music get longer cooldowns (continuous sounds); discrete
 * sounds like doorbell get short ones so separate rings still register.
 */
const DEFAULT_COOLDOWN_MS = 4000
const CATEGORY_COOLDOWN_MS: Record<string, number> = {
  speech: 30_000,
  music: 30_000,
  water: 15_000,
  appliance: 20_000,
  rain: 60_000,
  laughter: 8000,
}
/** Frontend mirror of the backend category map for label attribution. */
const CATEGORY_HINT_LABELS = new Map<string, string[]>([
  ['doorbell', ['Doorbell']],
  ['knock', ['Knock']],
  ['phone', ['Telephone', 'Telephone bell ringing', 'Ringtone', 'Telephone dialing, DTMF', 'Dial tone', 'Busy signal']],
  ['alarm', ['Alarm', 'Alarm clock', 'Buzzer', 'Smoke detector, smoke alarm', 'Fire alarm', 'Car alarm', 'Siren', 'Civil defense siren']],
  ['microwave', ['Microwave oven', 'Buzz']],
  ['appliance', ['Blender', 'Vacuum cleaner', 'Hair dryer', 'Electric shaver, electric razor', 'Mechanical fan', 'Sink (filling or washing)', 'Bathtub (filling or washing)', 'Toilet flush']],
  ['water', ['Water tap, faucet', 'Water', 'Gurgling', 'Stream', 'Waterfall', 'Ocean', 'Trickle, dribble']],
  ['speech', ['Speech', 'Conversation', 'Child speech, kid speaking', 'Narration, monologue', 'Babbling', 'Whispering', 'Hubbub, speech noise, speech babble']],
  ['laughter', ['Laughter', 'Giggle', 'Baby laughter', 'Chuckle, chortle']],
  ['baby_crying', ['Baby cry, infant cry', 'Crying, sobbing', 'Wail, moan']],
  ['dog', ['Dog', 'Bark', 'Yip', 'Howl', 'Bow-wow', 'Growling', 'Whimper (dog)']],
  ['cat', ['Cat', 'Meow', 'Purr', 'Hiss', 'Caterwaul']],
  ['vehicle_horn', ['Vehicle horn, car horn, honking', 'Air horn, truck horn', 'Train horn', 'Bicycle bell']],
  ['rain', ['Rain', 'Raindrop', 'Rain on surface', 'Thunder', 'Thunderstorm']],
  ['music', ['Music', 'Singing', 'Musical instrument', 'Song', 'Choir', 'Piano', 'Guitar', 'Drum']],
])

type EventListener = (event: SoundEvent) => void
type StatusListener = (status: PipelineStatus) => void

const soundRecognitionService = {
  status: 'idle' as PipelineStatus,
  recorder: null as MediaRecorder | null,
  stream: null as MediaStream | null,
  activeRequests: 0,
  movingScores: new Map<string, number[]>(),
  lastEventAt: new Map<string, number>(),
  eventListeners: new Set<EventListener>(),
  statusListeners: new Set<StatusListener>(),
  paused: false,

  // -- subscriptions ------------------------------------------------------

  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener)
    return () => this.eventListeners.delete(listener)
  },

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener)
    listener(this.status)
    return () => this.statusListeners.delete(listener)
  },

  setStatus(s: PipelineStatus) {
    if (this.status === s) return
    this.status = s
    this.statusListeners.forEach((l) => l(s))
  },

  // -- pipeline control ---------------------------------------------------

  /**
   * Start listening: takes ownership of the mic via audioService,
   * then records 1-second chunks for backend classification.
   */
  async start(): Promise<boolean> {
    if (this.status === 'listening' || this.status === 'model-loading') return true
    this.paused = false

    this.setStatus('model-loading')
    const modelReady = await this.probeModelWithRetry()
    if (!modelReady) {
      this.setStatus('model-unavailable')
      return false
    }

    this.setStatus('requesting-mic')
    const audioModule = await import('./audioService')
    try {
      await audioModule.default.acquire()
    } catch {
      this.setStatus(audioModule.default.state === 'denied' ? 'mic-denied' : 'mic-unsupported')
      return false
    }
    const stream = audioModule.default.getStream()
    if (!stream) {
      this.setStatus('mic-unsupported')
      return false
    }

    if (typeof MediaRecorder === 'undefined') {
      this.stop()
      this.setStatus('mic-unsupported')
      return false
    }

    this.stream = stream
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : ''
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
    this.recorder = recorder

    let chunkBlobs: Blob[] = []
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunkBlobs.push(e.data)
    }
    recorder.onerror = () => {
      this.setStatus('interrupted')
    }
    // If the mic track dies (device change, page suspension), reflect it.
    stream.getAudioTracks().forEach((track) => {
      track.addEventListener('ended', () => {
        if (this.recorder) this.setStatus('interrupted')
      })
    })

    recorder.onstop = () => {
      const blob = new Blob(chunkBlobs, { type: recorder.mimeType || 'audio/webm' })
      chunkBlobs = []
      if (blob.size > 0 && !this.paused) void this.classifyChunk(blob)
    }

    recorder.start(CHUNK_MS)
    this.setStatus('listening')
    return true
  },

  pause() {
    if (this.status !== 'listening') return
    this.paused = true
    this.setStatus('paused')
  },

  resume() {
    if (this.status !== 'paused') return
    this.paused = false
    this.setStatus('listening')
  },

  /** Fully stop: recorder, mic stream and state. */
  stop() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop()
      } catch {
        /* already stopped */
      }
    }
    this.recorder = null
    this.stream = null
    this.movingScores.clear()
    this.activeRequests = 0
    this.paused = false
    void import('./audioService').then((m) => m.default.release())
    this.setStatus('idle')
  },

  // -- model probe --------------------------------------------------------

  /** Ask the backend whether YAMNet is ready (no audio sent). */
  async probeModel(): Promise<boolean> {
    try {
      const caps = await api.capabilities()
      return caps.features?.audio_classify === true
    } catch {
      return false
    }
  },

  /**
   * Probe with patience: the backend loads YAMNet in a background thread
   * at startup, so an immediate 'not available' may just mean 'still
   * loading' (sound_model.loading = true). Retry for up to ~15 s before
   * declaring the model unavailable.
   */
  async probeModelWithRetry(totalMs = 15_000): Promise<boolean> {
    const started = Date.now()
    let sawLoading = false
    while (Date.now() - started < totalMs) {
      try {
        const caps = await api.capabilities()
        if (caps.features?.audio_classify === true) return true
        const loading = (caps as { sound_model?: { loading?: boolean } }).sound_model?.loading
        if (loading) sawLoading = true
        else if (sawLoading) {
          // Was loading, stopped, still unavailable → genuine failure.
          return false
        }
      } catch {
        return false // backend unreachable — not a loading state
      }
      await new Promise((r) => setTimeout(r, 1_500))
    }
    return false
  },

  // -- classification + post-processing ------------------------------------

  async classifyChunk(blob: Blob): Promise<void> {
    // Prevent overlapping requests from accumulating.
    if (this.activeRequests >= 2 || this.status !== 'listening') return
    this.activeRequests++
    try {
      const result = await api.uploadFile<ClassifyResponse>('/api/audio/classify', blob)
      this.processDetections(result)
    } catch (err) {
      const status = (err as { status?: number }).status
      if (status === 503) this.setStatus('model-unavailable')
      else this.setStatus('network-error')
      // Brief backoff so a dead backend isn't hammered every second.
      await new Promise((r) => setTimeout(r, 2000))
    } finally {
      this.activeRequests--
      // Recover from transient error states when the recorder is still
      // running (re-read status — it may have changed since the catch).
      const current = this.status as PipelineStatus
      if ((current === 'network-error' || current === 'interrupted') && this.recorder?.state === 'recording') {
        this.setStatus('listening')
      }
    }
  },

  /** Confidence filter → smoothing → duplicate suppression → emit events. */
  processDetections(result: ClassifyResponse) {
    if (this.status !== 'listening' && this.status !== 'paused') return
    const now = Date.now()

    // Update moving average per category (only detected candidates).
    const candidates = result.detected ?? []
    const seen = new Set<string>()
    for (const det of candidates) {
      seen.add(det.category)
      const window = this.movingScores.get(det.category) ?? []
      window.push(det.score)
      this.movingScores.set(det.category, window.slice(-CONFIRM_WINDOW))
    }
    // Decay: categories absent this chunk lose one history point.
    for (const [cat, window] of this.movingScores) {
      if (!seen.has(cat)) {
        const next = window.slice(1)
        if (next.length === 0) this.movingScores.delete(cat)
        else this.movingScores.set(cat, next)
      }
    }

    // Confirmation + cooldown filtering.
    for (const [category, window] of this.movingScores) {
      if (window.length < CONFIRM_WINDOW) continue
      const avg = window.reduce((a, b) => a + b, 0) / window.length
      if (avg < CONFIRM_THRESHOLD) continue

      const last = this.lastEventAt.get(category) ?? 0
      const cooldown = CATEGORY_COOLDOWN_MS[category] ?? DEFAULT_COOLDOWN_MS
      if (now - last < cooldown) continue

      // Find best original label for this category in this result.
      const bestLabel =
        result.top_labels?.find((t) => this.labelMatchesCategory(t.label, category))?.label ?? category

      const event: SoundEvent = {
        id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `ev-${now}-${category}`,
        category,
        label: bestLabel,
        score: Math.round(avg * 1000) / 1000,
        hint: candidates.find((c) => c.category === category)?.hint ?? '',
        timestamp: new Date().toISOString(),
      }
      this.lastEventAt.set(category, now)
      this.eventListeners.forEach((l) => l(event))
    }
  },

  /** Frontend mirror of the backend category map for label attribution. */
  labelMatchesCategory(label: string, category: string): boolean {
    return CATEGORY_HINT_LABELS.get(category)?.includes(label) ?? false
  },

  /** Whether the pipeline is currently active. */
  get isRunning(): boolean {
    return this.status === 'listening' || this.status === 'paused'
  },
}

export const CATEGORY_META: Record<string, { icon: string; cooldownMs: number }> = {
  doorbell: { icon: 'doorbell', cooldownMs: DEFAULT_COOLDOWN_MS },
  knock: { icon: 'knock', cooldownMs: DEFAULT_COOLDOWN_MS },
  phone: { icon: 'phone', cooldownMs: DEFAULT_COOLDOWN_MS },
  alarm: { icon: 'alarm', cooldownMs: DEFAULT_COOLDOWN_MS },
  microwave: { icon: 'microwave', cooldownMs: 12_000 },
  appliance: { icon: 'appliance', cooldownMs: 20_000 },
  water: { icon: 'water', cooldownMs: 15_000 },
  speech: { icon: 'speech', cooldownMs: 30_000 },
  laughter: { icon: 'laughter', cooldownMs: 8000 },
  baby_crying: { icon: 'baby', cooldownMs: 8000 },
  dog: { icon: 'dog', cooldownMs: 6000 },
  cat: { icon: 'cat', cooldownMs: 6000 },
  vehicle_horn: { icon: 'horn', cooldownMs: 6000 },
  rain: { icon: 'rain', cooldownMs: 60_000 },
  music: { icon: 'music', cooldownMs: 30_000 },
}

export default soundRecognitionService
