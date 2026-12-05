import { LEFT_HAND_START, RIGHT_HAND_START, type Frame } from './ml/landmarks'

const STORAGE_KEY = 'intheloop.signbridge.custom-signs.v1'
const SAMPLE_FRAMES = 18
const FEATURE_COUNT = 66

export type GestureSequence = number[][]

export interface CustomSign {
  id: string
  label: string
  samples: GestureSequence[]
  createdAt: string
}

export interface CustomSignMatch {
  sign: CustomSign
  distance: number
  confidence: number
}

export interface CustomSignSampleReview {
  consistent: boolean
  mostDifferentSample: number
  maximumDistance: number
}

export function readHand(frame: Frame): number[][] | null {
  for (const start of [RIGHT_HAND_START, LEFT_HAND_START]) {
    const points: number[][] = []
    for (let index = 0; index < 21; index += 1) {
      const offset = (start + index) * 3
      const point = [frame[offset], frame[offset + 1], frame[offset + 2]]
      if (!point.every(Number.isFinite)) {
        points.length = 0
        break
      }
      points.push(point as number[])
    }
    if (points.length === 21) return points
  }
  return null
}

function interpolate(a: number[], b: number[], amount: number): number[] {
  return a.map((value, index) => value + ((b[index] ?? value) - value) * amount)
}

function resample(sequence: number[][]): GestureSequence {
  if (sequence.length === SAMPLE_FRAMES) return sequence
  if (sequence.length < 2) throw new Error('Keep your hand visible while recording a sign.')
  return Array.from({ length: SAMPLE_FRAMES }, (_, index) => {
    const position = (index * (sequence.length - 1)) / (SAMPLE_FRAMES - 1)
    const lower = Math.floor(position)
    const upper = Math.min(sequence.length - 1, lower + 1)
    return interpolate(sequence[lower] ?? [], sequence[upper] ?? [], position - lower)
  })
}

/** Wrist-centered hand pose plus wrist travel, resampled to a fixed-length sequence. */
export function sequenceFromFrames(frames: Frame[]): GestureSequence {
  const hands = frames.map(readHand).filter((hand): hand is number[][] => hand !== null)
  if (hands.length < 12) throw new Error('Keep one hand clearly in view for the whole recording.')
  const firstWrist = hands[0]?.[0] ?? [0, 0, 0]
  const referenceScale = Math.max(1e-4, Math.hypot(
    (hands[0]?.[9]?.[0] ?? 0) - firstWrist[0]!,
    (hands[0]?.[9]?.[1] ?? 0) - firstWrist[1]!,
    (hands[0]?.[9]?.[2] ?? 0) - firstWrist[2]!,
  ))
  const features = hands.map((points) => {
    const wrist = points[0] ?? [0, 0, 0]
    const scale = Math.max(1e-4, Math.hypot(
      (points[9]?.[0] ?? 0) - wrist[0]!,
      (points[9]?.[1] ?? 0) - wrist[1]!,
      (points[9]?.[2] ?? 0) - wrist[2]!,
    ))
    const relative = points.flatMap((point) => [
      ((point[0] ?? 0) - wrist[0]!) / scale,
      ((point[1] ?? 0) - wrist[1]!) / scale,
      ((point[2] ?? 0) - wrist[2]!) / scale,
    ])
    const travel = [0, 1, 2].map((axis) => ((wrist[axis] ?? 0) - (firstWrist[axis] ?? 0)) / referenceScale)
    return [...relative, ...travel]
  })
  return resample(features)
}

export function loadCustomSigns(): CustomSign[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((item): item is CustomSign =>
      typeof item?.id === 'string' &&
      typeof item?.label === 'string' &&
      Array.isArray(item?.samples) &&
      item.samples.length > 0 &&
      item.samples.every((sample: unknown) =>
        Array.isArray(sample) && sample.length === SAMPLE_FRAMES &&
        sample.every((row: unknown) => Array.isArray(row) && row.length === FEATURE_COUNT && row.every(Number.isFinite)),
      ),
    )
  } catch {
    return []
  }
}

export function saveCustomSigns(signs: CustomSign[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(signs))
  } catch {
    throw new Error('Could not save your signs in this browser. Check that local storage is available.')
  }
}

function dtwDistance(left: GestureSequence, right: GestureSequence): number {
  const rows = left.length + 1
  const columns = right.length + 1
  const costs = Array.from({ length: rows }, () => new Float64Array(columns).fill(Number.POSITIVE_INFINITY))
  costs[0]![0] = 0
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < columns; j += 1) {
      const a = left[i - 1] ?? []
      const b = right[j - 1] ?? []
      let squared = 0
      for (let k = 0; k < FEATURE_COUNT; k += 1) squared += ((a[k] ?? 0) - (b[k] ?? 0)) ** 2
      const cost = Math.sqrt(squared / FEATURE_COUNT)
      costs[i]![j] = cost + Math.min(costs[i - 1]![j]!, costs[i]![j - 1]!, costs[i - 1]![j - 1]!)
    }
  }
  return (costs[rows - 1]?.[columns - 1] ?? Infinity) / (left.length + right.length)
}

/** Check whether the recorded examples are close enough to learn as one sign. */
export function reviewCustomSignSamples(samples: GestureSequence[]): CustomSignSampleReview {
  if (samples.length < 2) return { consistent: false, mostDifferentSample: 0, maximumDistance: Infinity }
  const totals = samples.map(() => 0)
  const counts = samples.map(() => 0)
  let maximumDistance = 0
  for (let left = 0; left < samples.length; left += 1) {
    for (let right = left + 1; right < samples.length; right += 1) {
      const distance = dtwDistance(samples[left]!, samples[right]!)
      totals[left] = (totals[left] ?? 0) + distance
      totals[right] = (totals[right] ?? 0) + distance
      counts[left] = (counts[left] ?? 0) + 1
      counts[right] = (counts[right] ?? 0) + 1
      maximumDistance = Math.max(maximumDistance, distance)
    }
  }
  const mostDifferentSample = totals.reduce((best, total, index) =>
    total / (counts[index] || 1) > (totals[best] ?? 0) / (counts[best] || 1) ? index : best, 0)
  return { consistent: maximumDistance <= 0.28, mostDifferentSample, maximumDistance }
}

export function matchCustomSign(sequence: GestureSequence, signs: CustomSign[]): CustomSignMatch | null {
  if (signs.length === 0) return null
  const ranked = signs.map((sign) => ({
    sign,
    distance: Math.min(...sign.samples.map((sample) => dtwDistance(sequence, sample))),
  })).sort((a, b) => a.distance - b.distance)
  const best = ranked[0]
  const next = ranked[1]
  // A wide threshold makes unrelated hand poses match whichever sign happens
  // to be closest (often a waving "Hi"). Prefer a miss over a confident lie.
  if (!best || best.distance > 0.28 || (next && next.distance - best.distance < 0.07)) return null
  return { ...best, confidence: Math.max(0.5, Math.min(0.99, 1 - best.distance / 0.56)) }
}
