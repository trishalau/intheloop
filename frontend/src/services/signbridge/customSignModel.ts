import { LEFT_HAND_START, RIGHT_HAND_START, type Frame } from './ml/landmarks'

const STORAGE_KEY = 'intheloop.signbridge.custom-signs.v1'
const SAMPLE_FRAMES = 18
const LEGACY_FEATURE_COUNT = 66
const HAND_FEATURE_COUNT = 67
const FEATURE_COUNT = HAND_FEATURE_COUNT * 2 + 3

export type GestureSequence = number[][]
export type CustomSignHandMode = 'one' | 'both'
export type SignHandSide = 'left' | 'right' | 'both'

export interface CustomSign {
  id: string
  label: string
  handMode?: CustomSignHandMode
  sampleHandSides?: SignHandSide[]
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

function readHandAt(frame: Frame, start: number): number[][] | null {
  const points: number[][] = []
  for (let index = 0; index < 21; index += 1) {
    const offset = (start + index) * 3
    const point = [frame[offset], frame[offset + 1], frame[offset + 2]]
    if (!point.every(Number.isFinite)) return null
    points.push(point as number[])
  }
  return points
}

export function readHands(frame: Frame): { left: number[][] | null; right: number[][] | null } {
  return {
    left: readHandAt(frame, LEFT_HAND_START),
    right: readHandAt(frame, RIGHT_HAND_START),
  }
}

export function readHand(frame: Frame): number[][] | null {
  const hands = readHands(frame)
  return hands.right ?? hands.left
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

/** Two wrist-centered hand poses, travel, and relative spacing in a fixed sequence. */
export function sequenceFromFrames(frames: Frame[], handSide: SignHandSide = 'both'): GestureSequence {
  const detectedHands = frames.map(readHands)
  const leftFrames = detectedHands.filter(({ left }) => left !== null).length
  const rightFrames = detectedHands.filter(({ right }) => right !== null).length
  // Prefer the requested side when the tracker sees it, but fall back to the
  // detected hand when camera mirroring or handedness labels are reversed.
  const requestedFrames = handSide === 'left' ? leftFrames : handSide === 'right' ? rightFrames : 0
  const selectedHand: 'left' | 'right' = handSide !== 'both' && requestedFrames >= 6
    ? handSide
    : leftFrames >= rightFrames ? 'left' : 'right'
  const observations = detectedHands.filter(({ left, right }) =>
    handSide === 'both' ? left !== null && right !== null : selectedHand === 'left' ? left !== null : right !== null,
  )
  if (observations.length < 6) {
    throw new Error(handSide === 'both'
      ? 'Keep both hands clearly in view for the whole recording.'
      : `Keep your ${handSide} hand clearly in view for the whole recording.`)
  }

  const firstWrist = {
    left: observations.find(({ left }) => left !== null)?.left?.[0] ?? null,
    right: observations.find(({ right }) => right !== null)?.right?.[0] ?? null,
  }
  const scaleFor = (points: number[][]): number => {
    const wrist = points[0] ?? [0, 0, 0]
    const knuckle = points[9] ?? wrist
    return Math.max(1e-4, Math.hypot(
      (knuckle[0] ?? 0) - (wrist[0] ?? 0),
      (knuckle[1] ?? 0) - (wrist[1] ?? 0),
      (knuckle[2] ?? 0) - (wrist[2] ?? 0),
    ))
  }
  const referenceScale = {
    left: firstWrist.left ? scaleFor(observations.find(({ left }) => left !== null)!.left!) : 1,
    right: firstWrist.right ? scaleFor(observations.find(({ right }) => right !== null)!.right!) : 1,
  }
  const handFeatures = (points: number[][] | null, side: 'left' | 'right'): number[] => {
    if (!points) return Array(HAND_FEATURE_COUNT).fill(0)
    const wrist = points[0] ?? [0, 0, 0]
    const scale = scaleFor(points)
    const relative = points.flatMap((point) => [
      ((point[0] ?? 0) - wrist[0]!) / scale,
      ((point[1] ?? 0) - wrist[1]!) / scale,
      ((point[2] ?? 0) - wrist[2]!) / scale,
    ])
    const start = firstWrist[side] ?? wrist
    const travel = [0, 1, 2].map((axis) => ((wrist[axis] ?? 0) - (start[axis] ?? 0)) / referenceScale[side])
    return [...relative, ...travel, 1]
  }
  const features = observations.map(({ left, right }) => {
    if (handSide !== 'both') {
      const points = selectedHand === 'left' ? left : right
      return [...handFeatures(points, selectedHand), ...Array(HAND_FEATURE_COUNT + 3).fill(0)]
    }
    let spacing = [0, 0, 0]
    if (left && right) {
      const scale = Math.max(1e-4, (scaleFor(left) + scaleFor(right)) / 2)
      spacing = [0, 1, 2].map((axis) => ((right[0]?.[axis] ?? 0) - (left[0]?.[axis] ?? 0)) / scale)
    }
    return [...handFeatures(left, 'left'), ...handFeatures(right, 'right'), ...spacing]
  })
  return resample(features)
}

/** Convert one-handed samples to a shared orientation so either hand can match. */
function normalizeOneHandedness(sequence: GestureSequence, side: SignHandSide): GestureSequence {
  if (side !== 'left') return sequence
  return sequence.map((row) => {
    if (row.length !== FEATURE_COUNT) return row
    const normalized = [...row]
    for (let index = 0; index < 63; index += 3) normalized[index] = -(normalized[index] ?? 0)
    normalized[63] = -(normalized[63] ?? 0)
    return normalized
  })
}

export function loadCustomSigns(): CustomSign[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((item): item is CustomSign =>
      typeof item?.id === 'string' &&
      typeof item?.label === 'string' &&
      (item?.handMode === undefined || item.handMode === 'one' || item.handMode === 'both') &&
      (item?.sampleHandSides === undefined || Array.isArray(item.sampleHandSides) && item.sampleHandSides.every((side: unknown) => side === 'left' || side === 'right' || side === 'both')) &&
      Array.isArray(item?.samples) &&
      item.samples.length > 0 &&
      item.samples.every((sample: unknown) =>
        Array.isArray(sample) && sample.length === SAMPLE_FRAMES &&
        sample.every((row: unknown) => Array.isArray(row) && (row.length === FEATURE_COUNT || row.length === LEGACY_FEATURE_COUNT) && row.every(Number.isFinite)),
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
  const featureCount = left[0]?.length ?? 0
  if (featureCount === 0 || right[0]?.length !== featureCount) return Infinity
  const rows = left.length + 1
  const columns = right.length + 1
  const costs = Array.from({ length: rows }, () => new Float64Array(columns).fill(Number.POSITIVE_INFINITY))
  costs[0]![0] = 0
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < columns; j += 1) {
      const a = left[i - 1] ?? []
      const b = right[j - 1] ?? []
      let squared = 0
      for (let k = 0; k < featureCount; k += 1) squared += ((a[k] ?? 0) - (b[k] ?? 0)) ** 2
      const cost = Math.sqrt(squared / featureCount)
      costs[i]![j] = cost + Math.min(costs[i - 1]![j]!, costs[i]![j - 1]!, costs[i - 1]![j - 1]!)
    }
  }
  return (costs[rows - 1]?.[columns - 1] ?? Infinity) / (left.length + right.length)
}

/** Check whether the recorded examples are close enough to learn as one sign. */
export function reviewCustomSignSamples(samples: GestureSequence[], sampleHandSides?: SignHandSide[]): CustomSignSampleReview {
  if (samples.length < 2) return { consistent: false, mostDifferentSample: 0, maximumDistance: Infinity }
  const comparableSamples = samples.map((sample, index) => normalizeOneHandedness(sample, sampleHandSides?.[index] ?? 'both'))
  const totals = samples.map(() => 0)
  const counts = samples.map(() => 0)
  let maximumDistance = 0
  for (let left = 0; left < samples.length; left += 1) {
    for (let right = left + 1; right < samples.length; right += 1) {
      const distance = dtwDistance(comparableSamples[left]!, comparableSamples[right]!)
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

export function matchCustomSign(sequence: GestureSequence, signs: CustomSign[], handSide: SignHandSide = 'both'): CustomSignMatch | null {
  if (signs.length === 0) return null
  const ranked = signs.map((sign) => ({
    sign,
    // Match against the closest saved example. Averaging samples made a good
    // example less useful when another sample varied, especially for moving signs.
    distance: Math.min(...sign.samples.map((sample) => {
      const sampleWidth = sample[0]?.length
      // Keep signs saved by the earlier single-hand model usable. Those samples
      // contain 66 features; the current tracker adds hand-presence features and
      // a second hand slot, so compare the matching first-hand projection.
      if (sampleWidth === LEGACY_FEATURE_COUNT) {
        if (handSide !== 'left' && handSide !== 'right') return Infinity
        const normal = sequence.map((row) => row.slice(0, LEGACY_FEATURE_COUNT))
        const mirrored = normalizeOneHandedness(sequence, 'left').map((row) => row.slice(0, LEGACY_FEATURE_COUNT))
        return Math.min(dtwDistance(normal, sample), dtwDistance(mirrored, sample))
      }
      if (sampleWidth !== FEATURE_COUNT) return Infinity
      if (sign.handMode === 'one') {
        if (handSide !== 'left' && handSide !== 'right') return Infinity
        // Camera mirroring and handedness labels can vary between recording
        // and live use. Compare both orientations so either hand can match.
        const queryMirrored = normalizeOneHandedness(sequence, 'left')
        const sampleMirrored = normalizeOneHandedness(sample, 'left')
        return Math.min(
          dtwDistance(sequence, sample),
          dtwDistance(sequence, sampleMirrored),
          dtwDistance(queryMirrored, sample),
          dtwDistance(queryMirrored, sampleMirrored),
        )
      }
      if (sign.handMode === 'both' && handSide !== 'both') return Infinity
      if (sign.handMode === undefined) return Infinity
      return dtwDistance(sequence, sample)
    })),
  })).sort((a, b) => a.distance - b.distance)
  const best = ranked[0]
  const next = ranked[1]
  // A wide threshold makes unrelated hand poses match whichever sign happens
  // to be closest (often a waving "Hi"). Prefer a miss over a confident lie.
  // LocalAslSession requires the same result in consecutive windows. Keep only
  // a tiny margin here so similar signs can still be recognized consistently.
  if (!best || best.distance > 0.28 || (next && next.distance - best.distance < 0.005)) return null
  return { ...best, confidence: Math.max(0.5, Math.min(0.99, 1 - best.distance / 0.56)) }
}
