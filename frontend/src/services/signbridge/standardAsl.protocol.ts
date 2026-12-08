export type StandardAslRequest =
  | { type: 'init' }
  | { type: 'frame'; bitmap: ImageBitmap; timestamp: number }
  | { type: 'close' }

export type StandardAslResponse =
  | { type: 'landmarks-ready' }
  | { type: 'status'; message: string }
  | { type: 'frame'; frame: Float32Array; timestamp: number; elapsedMs: number; hands: number; face: boolean; pose: boolean }
  | { type: 'error'; message: string }

