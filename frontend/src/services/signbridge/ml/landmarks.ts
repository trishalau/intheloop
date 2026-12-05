/** Two 21-point hand slots in camera coordinates. */
export const N_HAND = 21
export const LEFT_HAND_START = 0
export const RIGHT_HAND_START = N_HAND
export const FRAME_LENGTH = N_HAND * 2 * 3

export type Frame = Float32Array

export function emptyFrame(): Frame {
  return new Float32Array(FRAME_LENGTH).fill(Number.NaN)
}

export function handsMissing(frame: Frame): boolean {
  return (
    Number.isNaN(frame[LEFT_HAND_START * 3] ?? Number.NaN) &&
    Number.isNaN(frame[RIGHT_HAND_START * 3] ?? Number.NaN)
  )
}
