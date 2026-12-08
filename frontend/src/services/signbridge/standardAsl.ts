import type { StandardAslRequest, StandardAslResponse } from './standardAsl.protocol'
import type { CompiledModel, Tensor } from '@litertjs/core'

const FRAME_POINTS = 543
const FRAME_CHANNELS = 3
const MAX_MODEL_FRAMES = 384
let liteRtRuntimeReady: Promise<void> | null = null

export interface StandardAslDiagnostics {
  frames: number
  hands: number
  face: boolean
  pose: boolean
  frameMs: number
  frameRate: number
  width: number
  height: number
}

export interface StandardAslPrediction {
  candidates: { label: string; score: number }[]
  elapsedMs: number
  frames: number
}

export class StandardAslSession {
  private readonly worker: Worker
  private video: HTMLVideoElement | null = null
  private frameCallback = 0
  private busy = false
  private lastFrameAt = 0
  private capturing = false
  private disposed = false
  private sequence: Float32Array[] = []
  private lastFeatureTimestamp = 0
  private model: CompiledModel | null = null
  private labels: string[] = []
  private TensorConstructor: typeof Tensor | null = null
  private readonly onStatus: (status: 'loading' | 'ready' | 'error', detail?: string) => void
  private readonly onDiagnostics: (diagnostics: StandardAslDiagnostics) => void
  private readonly onPrediction: (prediction: StandardAslPrediction) => void
  private readonly resolveReady: () => void
  private readonly rejectReady: (error: Error) => void
  private readonly ready: Promise<void>

  private constructor(
    onStatus: StandardAslSession['onStatus'],
    onDiagnostics: StandardAslSession['onDiagnostics'],
    onPrediction: StandardAslSession['onPrediction'],
  ) {
    this.onStatus = onStatus
    this.onDiagnostics = onDiagnostics
    this.onPrediction = onPrediction
    let resolveReady!: () => void
    let rejectReady!: (error: Error) => void
    this.ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve
      rejectReady = reject
    })
    this.resolveReady = resolveReady
    this.rejectReady = rejectReady
    this.worker = new Worker(new URL('./standardAsl.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (event: MessageEvent<StandardAslResponse>) => this.handleMessage(event.data)
    this.worker.onerror = (event) => this.fail(event.message || 'The ASL model worker could not start.')
    this.worker.postMessage({ type: 'init' } satisfies StandardAslRequest)
  }

  static create(
    onStatus: StandardAslSession['onStatus'],
    onDiagnostics: StandardAslSession['onDiagnostics'],
    onPrediction: StandardAslSession['onPrediction'],
  ): StandardAslSession {
    return new StandardAslSession(onStatus, onDiagnostics, onPrediction)
  }

  private handleMessage(message: StandardAslResponse): void {
    if (message.type === 'landmarks-ready') {
      this.resolveReady()
    } else if (message.type === 'status') {
      this.onStatus('loading', message.message)
    } else if (message.type === 'error') {
      this.fail(message.message)
    } else if (message.type === 'frame') {
      this.busy = false
      if (this.capturing && this.sequence.length < MAX_MODEL_FRAMES) {
        this.sequence.push(message.frame)
        const frameRate = this.lastFeatureTimestamp > 0 && message.timestamp > this.lastFeatureTimestamp
          ? 1000 / (message.timestamp - this.lastFeatureTimestamp)
          : 0
        this.lastFeatureTimestamp = message.timestamp
        const video = this.video
        this.onDiagnostics({
          frames: this.sequence.length,
          hands: message.hands,
          face: message.face,
          pose: message.pose,
          frameMs: message.elapsedMs,
          frameRate,
          width: video?.videoWidth ?? 0,
          height: video?.videoHeight ?? 0,
        })
      }
    }
  }

  private fail(message: string): void {
    this.onStatus('error', message)
    this.rejectReady(new Error(message))
  }

  async start(video: HTMLVideoElement): Promise<void> {
    this.video = video
    this.onStatus('loading', 'Loading the 250-sign ASL model and landmark trackers…')
    await Promise.all([this.ready, this.loadModel()])
    this.onStatus('ready', `Google Kaggle ASL Signs · ${this.labels.length} isolated signs`)
    this.scheduleFrame()
  }

  private async loadModel(): Promise<void> {
    const base = import.meta.env.BASE_URL
    const asset = (path: string) => new URL(`${base}signbridge/${path}`, location.origin)
    const [litert, labelResponse] = await Promise.all([
      import('@litertjs/core'),
      fetch(asset('asl-model/sign_to_prediction_index_map.json')),
    ])
    if (!labelResponse.ok) throw new Error('The ASL model label list could not load.')
    const labelIndices = await labelResponse.json() as Record<string, number>
    this.labels = Array.from({ length: 250 }, (_, index) =>
      Object.entries(labelIndices).find(([, labelIndex]) => labelIndex === index)?.[0] ?? '',
    )
    if (this.labels.some((label) => !label)) throw new Error('The ASL model label list is incomplete.')
    if (!liteRtRuntimeReady) {
      liteRtRuntimeReady = litert.loadLiteRt(asset('vendor/litert/wasm/').href)
        .then(() => undefined)
        .catch((error: unknown) => {
          liteRtRuntimeReady = null
          throw error
        })
    }
    await liteRtRuntimeReady
    this.model = await litert.loadAndCompile(asset('asl-model/model.tflite'), {
      accelerator: 'wasm',
      cpuOptions: { numThreads: 2 },
    })
    this.TensorConstructor = litert.Tensor
    const input = this.model.getInputDetails()[0]
    if (!input || input.shape.length !== 3 || input.shape[1] !== FRAME_POINTS || input.shape[2] !== FRAME_CHANNELS) {
      throw new Error(`The downloaded ASL model expects an unsupported input shape: ${input?.shape.join(' × ') ?? 'unknown'}.`)
    }
  }

  private scheduleFrame(): void {
    const video = this.video
    if (!video || this.disposed) return
    const tick = (now: number) => {
      if (this.disposed || !this.video) return
      // The source competition model was evaluated around 5 frames/second.
      // Keep its holistic landmarks useful while avoiding work on every camera frame.
      if (this.capturing && !this.busy && now - this.lastFrameAt >= 190 && video.readyState >= 2 && video.videoWidth > 0) {
        this.busy = true
        this.lastFrameAt = now
        const width = Math.min(640, video.videoWidth)
        const height = Math.max(1, Math.round((video.videoHeight * width) / video.videoWidth))
        void createImageBitmap(video, { resizeWidth: width, resizeHeight: height })
          .then((bitmap) => {
            if (this.disposed) {
              bitmap.close()
              this.busy = false
              return
            }
            this.worker.postMessage({ type: 'frame', bitmap, timestamp: now } satisfies StandardAslRequest, [bitmap])
          })
          .catch(() => {
            this.busy = false
          })
      }
      if ('requestVideoFrameCallback' in video) this.frameCallback = video.requestVideoFrameCallback(tick)
      else this.frameCallback = requestAnimationFrame(() => tick(performance.now()))
    }
    if ('requestVideoFrameCallback' in video) this.frameCallback = video.requestVideoFrameCallback(tick)
    else this.frameCallback = requestAnimationFrame(() => tick(performance.now()))
  }

  beginSign(): void {
    this.sequence = []
    this.capturing = true
    this.lastFeatureTimestamp = 0
    this.onDiagnostics({ frames: 0, hands: 0, face: false, pose: false, frameMs: 0, frameRate: 0, width: this.video?.videoWidth ?? 0, height: this.video?.videoHeight ?? 0 })
  }

  recognizeSign(): void {
    this.capturing = false
    if (this.sequence.length === 0) {
      this.onStatus('error', 'No camera frames were captured. Check that your face and hands are in view, then try again.')
      return
    }
    const frames = this.sequence
    this.sequence = []
    void this.predict(frames)
  }

  private async predict(frames: Float32Array[]): Promise<void> {
    if (!this.model || !this.TensorConstructor || frames.length === 0) {
      this.onStatus('error', 'The ASL model or camera sequence is unavailable. Start a new sign capture.')
      return
    }
    const selected = frames.slice(0, MAX_MODEL_FRAMES)
    const inputValues = new Float32Array(selected.length * FRAME_POINTS * FRAME_CHANNELS)
    for (let index = 0; index < selected.length; index += 1) {
      inputValues.set(selected[index], index * FRAME_POINTS * FRAME_CHANNELS)
    }
    const input = new this.TensorConstructor(inputValues, [selected.length, FRAME_POINTS, FRAME_CHANNELS])
    const startedAt = performance.now()
    try {
      const output = await this.model.run(input)
      const values = Array.from(await output[0].data(), Number)
      const max = Math.max(...values)
      const exp = values.map((value) => Math.exp(value - max))
      const total = exp.reduce((sum, value) => sum + value, 0) || 1
      const candidates = exp
        .map((score, index) => ({ label: this.labels[index], score: score / total }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
      this.onPrediction({ candidates, elapsedMs: performance.now() - startedAt, frames: selected.length })
    } catch (error) {
      this.onStatus('error', error instanceof Error ? error.message : 'The ASL model could not analyze this sign.')
    } finally {
      input.delete()
    }
  }

  cancelSign(): void {
    this.capturing = false
    this.sequence = []
  }

  dispose(): void {
    this.disposed = true
    this.capturing = false
    const video = this.video
    if (video && 'cancelVideoFrameCallback' in video && this.frameCallback) video.cancelVideoFrameCallback(this.frameCallback)
    else if (this.frameCallback) cancelAnimationFrame(this.frameCallback)
    this.worker.postMessage({ type: 'close' } satisfies StandardAslRequest)
    this.worker.terminate()
    this.model?.delete()
    this.model = null
    this.TensorConstructor = null
    this.video = null
  }
}
