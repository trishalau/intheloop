/**
 * Shared camera service.
 *
 * Owns the getUserMedia video stream. The camera is NEVER activated
 * automatically — only after an explicit user action (attach → start()).
 */

export type CameraState = 'idle' | 'starting' | 'active' | 'denied' | 'unsupported' | 'error'
export type CameraFacing = 'user' | 'environment'

type StateListener = (state: CameraState) => void

interface CameraService {
  stream: MediaStream | null
  stateListeners: Set<StateListener>
  state: CameraState
  facing: CameraFacing
  isSupported(): boolean
  onState(listener: StateListener): () => void
  setState(s: CameraState): void
  getStream(): MediaStream | null
  start(facing?: CameraFacing): Promise<MediaStream>
  flip(): Promise<MediaStream>
  release(notify?: boolean): void
  checkAvailability(): Promise<'available' | 'denied' | 'unavailable'>
}

const cameraService: CameraService = {
  stream: null as MediaStream | null,
  stateListeners: new Set<StateListener>(),
  state: 'idle' as CameraState,
  facing: 'user' as CameraFacing,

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

  setState(s: CameraState) {
    this.state = s
    this.stateListeners.forEach((l) => l(s))
  },

  getStream(): MediaStream | null {
    return this.stream
  },

  /** Start camera preview. Rejects with a stable error code string. */
  async start(facing?: CameraFacing): Promise<MediaStream> {
    const target: CameraFacing = facing ?? this.facing
    if (this.stream && this.facing === target && this.stream.getVideoTracks().some((t) => t.readyState === 'live')) {
      return this.stream
    }
    if (!this.isSupported()) {
      this.setState('unsupported')
      throw new Error('camera-unsupported')
    }
    this.facing = target
    this.setState('starting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: target, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      this.release(false)
      this.stream = stream
      this.setState('active')
      return stream
    } catch (err) {
      const name = (err as DOMException)?.name
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.setState('denied')
        throw new Error('camera-denied')
      }
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        this.setState('error')
        throw new Error('camera-not-found')
      }
      this.setState('error')
      throw new Error('camera-error')
    }
  },

  /** Switch between front and rear camera where supported. */
  async flip(): Promise<MediaStream> {
    return this.start(this.facing === 'user' ? 'environment' : 'user')
  },

  /** Stop all camera tracks and release the device. */
  release(notify = true) {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop())
      this.stream = null
    }
    if (notify && this.state !== 'denied' && this.state !== 'unsupported') this.setState('idle')
  },

  /** Non-intrusive availability probe — does NOT request permission. */
  async checkAvailability(): Promise<'available' | 'denied' | 'unavailable'> {
    if (!this.isSupported()) return 'unavailable'
    try {
      if (navigator.permissions?.query) {
        const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
        if (status.state === 'denied') return 'denied'
        if (status.state === 'granted') return 'available'
        return 'available'
      }
    } catch {
      /* Permissions API doesn't cover camera in all browsers — assume requestable */
    }
    return 'available'
  },
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => cameraService.release(false))
}

export default cameraService
