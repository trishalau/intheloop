import { TrackerClient } from './ml/tracker-client'
import { type Frame } from './ml/landmarks'
import {
  matchCustomSign,
  readHand,
  readHands,
  sequenceFromFrames,
  type CustomSign,
  type GestureSequence,
  type SignHandSide,
} from './customSignModel'

export type LocalTokenKind = 'word'
export type LocalStatus = 'loading' | 'listening' | 'error'

export interface LocalToken {
  text: string
  kind: LocalTokenKind
  confidence?: number
}

interface Capture {
  started: number
  duration: number
  lastSample: number
  frames: Frame[]
  onProgress?: (progress: { elapsedMs: number; detectedFrames: number; handDetected: boolean }) => void
  resolve: (sequence: GestureSequence) => void
  reject: (error: Error) => void
  timeout: number
  handSide: SignHandSide
}

const CUSTOM_SAMPLE_MS = 50
const CUSTOM_MIN_WINDOW_FRAMES = 6
const CUSTOM_MATCH_INTERVAL_MS = 150
const MIN_CUSTOM_SAMPLE_FRAMES = 6

/** Recognize only user-trained sign templates. Camera frames stay in this tab. */
export class LocalAslSession {
  private stopped = false
  private lastCustomSample = 0
  private lastCustomMatch = 0
  private customFrames: Array<{ frame: Frame; t: number }> = []
  private customCandidate = ''
  private customCandidateCount = 0
  private customLocked = ''
  private capture: Capture | null = null
  private signs: CustomSign[]
  private readonly tracker: TrackerClient
  private readonly recognitionWindowMs: number
  private readonly onToken: (token: LocalToken) => void
  private readonly onStatus: (status: LocalStatus, message?: string) => void

  private constructor(
    tracker: TrackerClient,
    signs: CustomSign[],
    recognitionWindowMs: number,
    onToken: (token: LocalToken) => void,
    onStatus: (status: LocalStatus, message?: string) => void,
  ) {
    this.tracker = tracker
    this.signs = signs
    this.recognitionWindowMs = recognitionWindowMs
    this.onToken = onToken
    this.onStatus = onStatus
  }

  static async create(
    signs: CustomSign[],
    onToken: (token: LocalToken) => void,
    onStatus: (status: LocalStatus, message?: string) => void,
    recognitionWindowMs = 1000,
  ): Promise<LocalAslSession> {
    onStatus('loading')
    try {
      const tracker = await TrackerClient.create()
      return new LocalAslSession(tracker, signs, recognitionWindowMs, onToken, onStatus)
    } catch (error) {
      onStatus('error', error instanceof Error ? error.message : 'The local hand tracker could not start.')
      throw error
    }
  }

  setCustomSigns(signs: CustomSign[]): void {
    this.signs = signs
    this.customFrames = []
    this.customCandidate = ''
    this.customCandidateCount = 0
    this.customLocked = ''
  }

  start(video: HTMLVideoElement): void {
    this.onStatus('listening')
    this.tracker.start(video, ({ frame, t }) => {
      if (this.stopped) return
      if (this.capture) {
        this.collectTrainingFrame(frame, t)
        return
      }
      this.classifyCustom(frame, t)
    })
  }

  recordExample(
    durationMs = 2800,
    onProgress?: Capture['onProgress'],
    handSide: SignHandSide = 'both',
  ): Promise<GestureSequence> {
    if (this.stopped) return Promise.reject(new Error('Start local recognition before recording examples.'))
    if (this.capture) return Promise.reject(new Error('A sample is already being recorded.'))
    return new Promise((resolve, reject) => {
      const started = performance.now()
      const timeout = window.setTimeout(() => {
        const capture = this.capture
        this.capture = null
        if (!capture) return
        if (capture.frames.length < MIN_CUSTOM_SAMPLE_FRAMES) {
          reject(new Error('The camera did not detect your hand clearly enough. Move it closer, keep it in frame, and try again.'))
          return
        }
        try {
          resolve(sequenceFromFrames(capture.frames, capture.handSide))
        } catch (error) {
          reject(error instanceof Error ? error : new Error('Could not make a sign sample.'))
        }
      }, durationMs + 5000)
      this.capture = { started, duration: durationMs, lastSample: 0, frames: [], onProgress, resolve, reject, timeout, handSide }
    })
  }

  private collectTrainingFrame(frame: Frame, time: number): void {
    const capture = this.capture
    if (!capture) return
    const hands = readHands(frame)
    const handDetected = capture.handSide === 'both'
      ? hands.left !== null && hands.right !== null
      : hands.left !== null || hands.right !== null
    if (handDetected && time - capture.lastSample >= CUSTOM_SAMPLE_MS) {
      capture.frames.push(frame.slice())
      capture.lastSample = time
    }
    capture.onProgress?.({
      elapsedMs: Math.max(0, time - capture.started),
      detectedFrames: capture.frames.length,
      handDetected,
    })
    if (time - capture.started < capture.duration || capture.frames.length < MIN_CUSTOM_SAMPLE_FRAMES) return
    this.capture = null
    clearTimeout(capture.timeout)
    try {
      capture.resolve(sequenceFromFrames(capture.frames, capture.handSide))
    } catch (error) {
      capture.reject(error instanceof Error ? error : new Error('Could not make a sign sample.'))
    }
  }

  private classifyCustom(frame: Frame, time: number): void {
    if (this.signs.length === 0) return
    if (time - this.lastCustomSample < CUSTOM_SAMPLE_MS) return
    this.lastCustomSample = time
    if (!readHand(frame)) {
      this.customFrames = []
      this.customCandidate = ''
      this.customCandidateCount = 0
      this.customLocked = ''
      return
    }
    this.customFrames.push({ frame: frame.slice(), t: time })
    while (this.customFrames[0] && time - this.customFrames[0].t > this.recognitionWindowMs) this.customFrames.shift()
    const windowDuration = time - (this.customFrames[0]?.t ?? time)
    if (
      this.customFrames.length < CUSTOM_MIN_WINDOW_FRAMES ||
      windowDuration < this.recognitionWindowMs ||
      time - this.lastCustomMatch < CUSTOM_MATCH_INTERVAL_MS
    ) return
    this.lastCustomMatch = time
    try {
      const sampledFrames = this.customFrames.map(({ frame: sampledFrame }) => sampledFrame)
      const hands = readHands(frame)
      const matches: NonNullable<ReturnType<typeof matchCustomSign>>[] = []
      for (const handSide of (['left', 'right', 'both'] as const)) {
        const isVisible = handSide === 'left' ? hands.left !== null : handSide === 'right' ? hands.right !== null : hands.left !== null && hands.right !== null
        if (!isVisible) continue
        try {
          const sequence = sequenceFromFrames(sampledFrames, handSide)
          const match = matchCustomSign(sequence, this.signs, handSide)
          if (match) matches.push(match)
        } catch {
          // Wait until the selected hand has enough clear frames in this window.
        }
      }
      const match = matches.sort((a, b) => a.distance - b.distance)[0] ?? null
      if (!match) {
        this.customCandidate = ''
        this.customCandidateCount = 0
        return
      }
      if (this.customCandidate === match.sign.id) this.customCandidateCount += 1
      else {
        this.customCandidate = match.sign.id
        this.customCandidateCount = 1
      }
      if (this.customCandidateCount >= 2 && this.customLocked !== match.sign.id) {
        this.customLocked = match.sign.id
        this.onToken({ text: match.sign.label, kind: 'word', confidence: match.confidence })
      }
    } catch {
      this.customCandidate = ''
      this.customCandidateCount = 0
    }
  }

  stop(): void {
    this.stopped = true
    if (this.capture) {
      clearTimeout(this.capture.timeout)
      this.capture.reject(new Error('Sign recognition stopped.'))
      this.capture = null
    }
    this.tracker.dispose()
  }
}
