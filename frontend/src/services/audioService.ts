/**
 * Shared microphone service.
 *
 * Single ownership of the getUserMedia audio stream so modules never compete
 * for the microphone. Consumers request access via acquire(); the media
 * track is fully released on release() or when the page unloads.
 */

export type MicState = 'idle' | 'requesting' | 'active' | 'denied' | 'unsupported' | 'error'

type LevelListener = (level: number) => void
type StateListener = (state: MicState) => void

const audioService = {
  stream: null as MediaStream | null,
  analyser: null as AnalyserNode | null,
  audioContext: null as AudioContext | null,
  rafId: null as number | null,
  levelListeners: new Set<LevelListener>(),
  stateListeners: new Set<StateListener>(),
  state: 'idle' as MicState,

  isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      (window.isSecureContext ?? true)
    )
  },

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener)
    listener(this.state)
    return () => this.stateListeners.delete(listener)
  },

  setState(s: MicState) {
    this.state = s
    this.stateListeners.forEach((l) => l(s))
  },

  onLevel(listener: LevelListener): () => void {
    this.levelListeners.add(listener)
    return () => this.levelListeners.delete(listener)
  },

  /** Current stream, if active. */
  getStream(): MediaStream | null {
    return this.stream
  },

  /**
   * Request microphone access. Resolves with the stream, or rejects with an
   * Error whose message is already user-friendly. If a stream is already
   * active it is reused.
   *
   * @param opts.speechMode — when true, request speech-call processing
   *   (echo cancellation + noise suppression) so TTS output is not captured
   *   back into speech recognition. Environmental listening (HearHome)
   *   defaults to raw audio.
   */
  async acquire(opts: { speechMode?: boolean } = {}): Promise<MediaStream> {
    if (this.stream && this.stream.getAudioTracks().some((t) => t.readyState === 'live')) {
      return this.stream
    }
    if (!this.isSupported()) {
      this.setState('unsupported')
      throw new Error('microphone-unsupported')
    }
    this.setState('requesting')
    try {
      // Environmental listening needs raw audio: echoCancellation /
      // noiseSuppression / autoGainControl suppress exactly the sounds
      // (doorbells, alarms, knocks, water) HearHome must detect. Speech
      // recognition opts IN to processing to avoid feedback loops.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: opts.speechMode
          ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          : { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      this.stream = stream
      this.setupAnalyser(stream)
      this.setState('active')
      return stream
    } catch (err) {
      const name = (err as DOMException)?.name
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.setState('denied')
        throw new Error('microphone-denied')
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.setState('error')
        throw new Error('microphone-not-found')
      }
      this.setState('error')
      throw new Error('microphone-error')
    }
  },

  setupAnalyser(stream: MediaStream) {
    const Ctx = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    try {
      const ctx = new Ctx()
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.75
      source.connect(analyser)
      this.audioContext = ctx
      this.analyser = analyser
      this.startLevelLoop()
    } catch {
      /* audio level monitoring unavailable; audio still usable */
    }
  },

  startLevelLoop() {
    if (!this.analyser) return
    const buffer = new Uint8Array(this.analyser.frequencyBinCount)
    const tick = () => {
      if (!this.analyser) return
      this.analyser.getByteFrequencyData(buffer)
      // RMS-ish average of frequency energy, normalised 0..1
      let sum = 0
      for (const v of buffer) sum += v * v
      const level = Math.min(1, Math.sqrt(sum / buffer.length) / 128)
      this.levelListeners.forEach((l) => l(level))
      this.rafId = requestAnimationFrame(tick)
    }
    this.rafId = requestAnimationFrame(tick)
  },

  stopLevelLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  },

  /** Release the microphone and all associated resources. */
  release() {
    this.stopLevelLoop()
    this.analyser?.disconnect()
    this.analyser = null
    void this.audioContext?.close().catch(() => undefined)
    this.audioContext = null
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop())
      this.stream = null
    }
    this.levelListeners.forEach((l) => l(0))
    if (this.state !== 'denied' && this.state !== 'unsupported') this.setState('idle')
  },

  /** Non-intrusive availability probe — does NOT request permission. */
  async checkAvailability(): Promise<'available' | 'denied' | 'unavailable'> {
    if (!this.isSupported()) return 'unavailable'
    try {
      if (navigator.permissions?.query) {
        const status = await navigator.permissions.query({ name: 'microphone' as PermissionName })
        if (status.state === 'denied') return 'denied'
        if (status.state === 'granted') return 'available'
        return 'available' // 'prompt' — still possible to request
      }
    } catch {
      /* permissions API not supporting microphone — assume requestable */
    }
    return 'available'
  },
}

// Always clean up when the tab closes so the mic indicator disappears.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => audioService.release())
}

export default audioService
