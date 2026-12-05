import { emptyFrame, LEFT_HAND_START, N_HAND, RIGHT_HAND_START, type Frame } from './landmarks'

export interface Point {
  x: number
  y: number
  z: number
}

export interface DetectedHand {
  points: readonly Point[]
  /** MediaPipe handedness labels assume the input image is mirrored. */
  label?: string
}

function write(frame: Frame, start: number, points: readonly Point[]): void {
  for (let index = 0; index < N_HAND; index += 1) {
    const point = points[index]
    if (!point) continue
    frame[(start + index) * 3] = point.x
    frame[(start + index) * 3 + 1] = point.y
    frame[(start + index) * 3 + 2] = point.z
  }
}

export function assembleFrame(hands: readonly DetectedHand[]): Frame {
  const frame = emptyFrame()
  const used = new Set<number>()
  for (const hand of hands.slice(0, 2)) {
    const side = hand.label === 'Left' ? RIGHT_HAND_START : LEFT_HAND_START
    if (used.has(side)) continue
    used.add(side)
    write(frame, side, hand.points)
  }
  return frame
}
