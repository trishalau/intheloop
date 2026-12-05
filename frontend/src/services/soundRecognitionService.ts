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

/** Minimal console logger (service layer has no UI context). */
const logger = {
  warn: (...args: unknown[]) => console.warn('[soundRecognition]', ...args),
  info: (...args: unknown[]) => console.info('[soundRecognition]', ...args),
}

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
 * Temporal smoothing: most categories must win N consecutive chunks
 * (moving-average score ≥ threshold) before an event fires. Brief knocks
 * use CATEGORY_CONFIRMATION below because they may fit in only one chunk.
 */
const CONFIRM_WINDOW = 2
/** Moving-average threshold for confirmation. */
const CONFIRM_THRESHOLD = 0.35
/** Brief knocks may only appear in one 1 s chunk, so confirm them at the
 * backend's candidate threshold instead of requiring a second chunk. */
const CATEGORY_CONFIRMATION: Record<string, { window: number; threshold: number }> = {
  doorbell: { window: 1, threshold: 0.12 },
  knock: { window: 1, threshold: 0.12 },
  ringing: { window: 1, threshold: 0.05 },
}
/**
 * Duplicate suppression: per-category cooldown after an event.
 * Speech/music get longer cooldowns (continuous sounds); discrete
 * sounds like doorbell get short ones so separate rings still register.
 */
const DEFAULT_COOLDOWN_MS = 4000
const CATEGORY_COOLDOWN_MS: Record<string, number> = {
  speech: 30_000,
  ringing: 30_000,
  water: 15_000,
  appliance: 20_000,
  rain: 60_000,
  laughter: 8000,
}
/** Frontend mirror of the backend category map for label attribution. */
const CATEGORY_HINT_LABELS = new Map<string, string[]>([
  ['doorbell', ['Doorbell', 'Chime', 'Beep, bleep', 'Sound effect']],
  ['knock', ['Knock', 'Door']],
  ['ringing', ['Ringtone', 'Alarm clock', 'Clock']],
  ['alarm', ['Alarm', 'Buzzer', 'Smoke detector, smoke alarm', 'Fire alarm', 'Car alarm', 'Siren', 'Civil defense siren']],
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
])

type EventListener = (event: SoundEvent) => void
type StatusListener = (status: PipelineStatus) => void

const soundRecognitionService = {
  status: 'idle' as PipelineStatus,
  recorder: null as MediaRecorder | null,
  stream: null as MediaStream | null,
  chunkTimer: null as ReturnType<typeof setTimeout> | null,
  activeRequests: 0,
  movingScores: new Map<string, number[]>(),
  lastEventAt: new Map<string, number>(),
  recentClockEvidenceAt: [] as number[],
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
    this.recentClockEvidenceAt = []

    this.setStatus('model-loading')
    const modelProbe = await this.probeModelWithRetry()
    if (modelProbe !== 'ready') {
      this.setStatus(modelProbe)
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

    // If the mic track dies (device change, page suspension), reflect it.
    stream.getAudioTracks().forEach((track) => {
      track.addEventListener('ended', () => {
        if (this.stream) this.setStatus('interrupted')
      })
    })

    this.setStatus('listening')
    // Chunk loop: a fresh MediaRecorder per window. Timeslice mode
    // (start(1000)) fires ondataavailable every second but onstop only
    // at the end — and non-first timeslice blobs lack WebM headers, so
    // they can't be decoded individually. Starting a new recorder each
    // window yields a complete, self-contained file per chunk.
    // (Must be called AFTER status becomes 'listening' — the loop's
    // entry guard checks it.)
    this.recursiveChunk(mimeType)
    return true
  },

  /** Record one CHUNK_MS window, classify it, then chain the next window. */
  recursiveChunk(mimeType: string) {
    const stream = this.stream
    const currentStatus = this.status as PipelineStatus
    if (!stream || (currentStatus !== 'listening' && currentStatus !== 'paused')) return
    if (currentStatus === 'paused') {
      // While paused, idle until resumed, then restart chunking.
      this.chunkTimer = setTimeout(() => this.recursiveChunk(mimeType), 500)
      return
    }
    let chunks: Blob[] = []
    let recorder: MediaRecorder
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
    } catch {
      this.setStatus('interrupted')
      return
    }
    this.recorder = recorder
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data)
    }
    recorder.onerror = () => this.setStatus('interrupted')
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
      chunks = []
      if (blob.size > 0) void this.classifyChunk(blob)
      // Chain the next window while still listening or paused.
      const s = this.status as PipelineStatus
      if (s === 'listening' || s === 'paused') {
        this.chunkTimer = setTimeout(() => this.recursiveChunk(mimeType), 50)
      }
    }
    recorder.start()
    this.chunkTimer = setTimeout(() => {
      if (recorder.state === 'recording') {
        try {
          recorder.stop()
        } catch {
          /* already stopping */
        }
      }
    }, CHUNK_MS)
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

  /** Fully stop: recorder, chain timer, mic stream and state. */
  stop() {
    if (this.chunkTimer !== null) {
      clearTimeout(this.chunkTimer)
      this.chunkTimer = null
    }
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
    this.recentClockEvidenceAt = []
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
  async probeModelWithRetry(totalMs = 15_000): Promise<'ready' | 'model-unavailable' | 'network-error'> {
    const started = Date.now()
    let sawLoading = false
    while (Date.now() - started < totalMs) {
      try {
        const caps = await api.capabilities()
        if (caps.features?.audio_classify === true) return 'ready'
        const loading = (caps as { sound_model?: { loading?: boolean } }).sound_model?.loading
        if (loading) sawLoading = true
        else if (sawLoading) {
          // Was loading, stopped, still unavailable → genuine failure.
          return 'model-unavailable'
        }
      } catch {
        // Keep a connection problem distinct from a responding backend
        // whose sound model failed to load.
        return 'network-error'
      }
      await new Promise((r) => setTimeout(r, 1_500))
    }
    return 'model-unavailable'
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
      if (status === 503) {
        this.setStatus('model-unavailable')
      } else if (status === 400) {
        // Decode failure (e.g. an unusable chunk) — skip this chunk but
        // KEEP listening; monitoring must not stop over one bad window.
        logger.warn('chunk rejected (decode failure); continuing')
      } else {
        this.setStatus('network-error')
      }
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
    const labels = result.top_labels ?? []
    const ringtoneScore = labels.find(({ label }) => label === 'Ringtone')?.score ?? 0

    // The supplied iPhone Radar/Radial sample is scored as Clock in an early
    // chunk, then Alarm/Siren as it gets louder. A phone ringtone instead has
    // strong Ringtone evidence. Use that short sequence to separate this timer
    // from phones, without turning Music into a logged sound category.
    if (labels.some(({ label, score }) => (label === 'Clock' || label === 'Alarm clock') && score >= 0.035)) {
      this.recentClockEvidenceAt.push(now)
    }
    this.recentClockEvidenceAt = this.recentClockEvidenceAt.filter((at) => now - at <= 5000)
    const recentClockBeforeAlarm = this.recentClockEvidenceAt.some((at) => now - at >= 1000)
    const alarmSequenceScore = Math.max(
      0,
      ...labels.filter(({ label }) => label === 'Alarm' || label === 'Siren').map(({ score }) => score),
    )
    const timerCooldown = CATEGORY_COOLDOWN_MS.ringing
    if (
      recentClockBeforeAlarm &&
      alarmSequenceScore >= 0.20 &&
      ringtoneScore < 0.10 &&
      now - (this.lastEventAt.get('ringing') ?? 0) >= timerCooldown
    ) {
      const event: SoundEvent = {
        id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `ev-${now}-ringing`,
        category: 'ringing',
        label: 'Alarm',
        score: Math.round(alarmSequenceScore * 1000) / 1000,
        hint: 'A phone or timer may be ringing.',
        timestamp: new Date().toISOString(),
      }
      this.lastEventAt.set('ringing', now)
      this.eventListeners.forEach((listener) => listener(event))
    }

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
      const confirmation = CATEGORY_CONFIRMATION[category] ?? {
        window: CONFIRM_WINDOW,
        threshold: CONFIRM_THRESHOLD,
      }
      if (window.length < confirmation.window) continue
      const avg = window.reduce((a, b) => a + b, 0) / window.length
      if (avg < confirmation.threshold) continue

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
  ringing: { icon: 'phone', cooldownMs: 30_000 },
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
}

export default soundRecognitionService
