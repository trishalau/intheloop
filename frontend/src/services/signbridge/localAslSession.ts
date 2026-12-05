import { api } from '@/services/api'
import { TrackerClient } from './ml/tracker-client'
import { type Frame } from './ml/landmarks'
import {
  matchCustomSign,
  readHand,
  sequenceFromFrames,
  type CustomSign,
  type GestureSequence,
} from './customSignModel'

export type LocalRecognitionMode = 'spelling' | 'combined'
export type LocalTokenKind = 'word' | 'letter'
export type LocalStatus = 'loading' | 'listening' | 'error'

export interface LocalToken {
  text: string
  kind: LocalTokenKind
  confidence?: number
}

interface LetterPrediction {
  letter: string | null
  bestGuess: string
  confidence: number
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
}

const LETTER_INTERVAL_MS = 180
const LETTER_THRESHOLD = 0.8
const CUSTOM_SAMPLE_MS = 100
const CUSTOM_WINDOW_MS = 2600
const CUSTOM_MIN_WINDOW_MS = 2000
const CUSTOM_MIN_WINDOW_FRAMES = 8
const MIN_CUSTOM_SAMPLE_FRAMES = 8

/** Stability and release handling for one-letter-at-a-time fingerspelling. */
class LetterSequence {
  private history: Array<{ letter: string | null; time: number }> = []
  private candidate = ''
  private candidateSince = 0
  private locked = ''

  update(prediction: LetterPrediction, time: number): string | null {
    const letter = prediction.confidence >= LETTER_THRESHOLD ? prediction.letter : null
    this.history.push({ letter, time })
    this.history = this.history.slice(-6)

    if (!letter) {
      const absent = this.history.filter((sample) => sample.letter === null).length
      this.candidate = ''
      if (absent >= 4) this.locked = ''
      return null
    }
    const matching = this.history.filter((sample) => sample.letter === letter)
    if (matching.length < 4) return null
    if (this.candidate !== letter) {
      this.candidate = letter
      this.candidateSince = matching[0]?.time ?? time
    }
    if (time - this.candidateSince < 600 || this.locked === letter) return null
    this.locked = letter
    return letter
  }

  reset(): void {
    this.history = []
    this.candidate = ''
    this.locked = ''
  }
}

/** Local A–Z spelling and user-trained sign templates. Camera frames stay in this tab. */
export class LocalAslSession {
  private stopped = false
  private letterBusy = false
  private letterDisabled = false
  private lastLetterRequest = 0
  private letterErrors = 0
  private lastCustomSample = 0
  private lastCustomMatch = 0
  private customFrames: Array<{ frame: Frame; t: number }> = []
  private customCandidate = ''
  private customCandidateCount = 0
  private customLocked = ''
  private capture: Capture | null = null
  private mode: LocalRecognitionMode
  private signs: CustomSign[]
  private readonly sequence = new LetterSequence()
  private readonly tracker: TrackerClient
  private readonly onToken: (token: LocalToken) => void
  private readonly onStatus: (status: LocalStatus, message?: string) => void

  private constructor(
    tracker: TrackerClient,
    mode: LocalRecognitionMode,
    signs: CustomSign[],
    onToken: (token: LocalToken) => void,
    onStatus: (status: LocalStatus, message?: string) => void,
  ) {
    this.tracker = tracker
    this.mode = mode
    this.signs = signs
    this.onToken = onToken
    this.onStatus = onStatus
  }

  static async create(
    mode: LocalRecognitionMode,
    signs: CustomSign[],
    onToken: (token: LocalToken) => void,
    onStatus: (status: LocalStatus, message?: string) => void,
  ): Promise<LocalAslSession> {
    onStatus('loading')
    try {
      const tracker = await TrackerClient.create()
      return new LocalAslSession(tracker, mode, signs, onToken, onStatus)
    } catch (error) {
      onStatus('error', error instanceof Error ? error.message : 'The local hand tracker could not start.')
      throw error
    }
  }

  setMode(mode: LocalRecognitionMode): void {
    this.mode = mode
    this.sequence.reset()
    this.customFrames = []
    this.customCandidate = ''
    this.customCandidateCount = 0
    this.customLocked = ''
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
      if (this.mode === 'spelling' || this.mode === 'combined') {
        void this.classifyLetter(frame, video)
      }
      if (this.mode === 'combined') {
        this.classifyCustom(frame, t)
      }
    })
  }

  recordExample(
    durationMs = 2800,
    onProgress?: Capture['onProgress'],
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
          resolve(sequenceFromFrames(capture.frames))
        } catch (error) {
          reject(error instanceof Error ? error : new Error('Could not make a sign sample.'))
        }
      }, durationMs + 5000)
      this.capture = { started, duration: durationMs, lastSample: 0, frames: [], onProgress, resolve, reject, timeout }
    })
  }

  private collectTrainingFrame(frame: Frame, time: number): void {
    const capture = this.capture
    if (!capture) return
    const handDetected = readHand(frame) !== null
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
      capture.resolve(sequenceFromFrames(capture.frames))
    } catch (error) {
      capture.reject(error instanceof Error ? error : new Error('Could not make a sign sample.'))
    }
  }

  private async classifyLetter(frame: Frame, video: HTMLVideoElement): Promise<void> {
    const now = performance.now()
    if (this.letterDisabled || this.letterBusy || now - this.lastLetterRequest < LETTER_INTERVAL_MS) return
    this.lastLetterRequest = now
    if (!readHand(frame)) {
      const committed = this.sequence.update({ letter: null, bestGuess: '', confidence: 0 }, now)
      if (committed) this.onToken({ text: committed, kind: 'letter' })
      return
    }
    const landmarks = readHand(frame)
    if (!landmarks) return
    this.letterBusy = true
    try {
      const prediction = await api.post<LetterPrediction>('/api/signs/recognise-letter', {
        landmarks,
        imageWidth: video.videoWidth,
        imageHeight: video.videoHeight,
      }, undefined, 2500)
      this.letterErrors = 0
      const committed = this.sequence.update(prediction, performance.now())
      if (committed) this.onToken({ text: committed, kind: 'letter', confidence: prediction.confidence })
    } catch (error) {
      this.letterErrors += 1
      if (this.letterErrors >= 3) this.letterDisabled = true
      if (this.letterErrors === 1 || this.letterErrors === 3) {
        this.onStatus('error', error instanceof Error ? error.message : 'The A–Z model could not be reached.')
      }
    } finally {
      this.letterBusy = false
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
    while (this.customFrames[0] && time - this.customFrames[0].t > CUSTOM_WINDOW_MS) this.customFrames.shift()
    const windowDuration = time - (this.customFrames[0]?.t ?? time)
    if (
      this.customFrames.length < CUSTOM_MIN_WINDOW_FRAMES ||
      windowDuration < CUSTOM_MIN_WINDOW_MS ||
      time - this.lastCustomMatch < 350
    ) return
    this.lastCustomMatch = time
    try {
      const match = matchCustomSign(sequenceFromFrames(this.customFrames.map(({ frame: sampledFrame }) => sampledFrame)), this.signs)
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
