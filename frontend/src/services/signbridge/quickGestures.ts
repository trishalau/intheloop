export type QuickGestureName = 'Thumb_Up' | 'Thumb_Down' | 'Open_Palm' | 'Closed_Fist' | 'Pointing_Up' | 'Victory' | 'ILoveYou'

export const QUICK_GESTURE_NAMES: QuickGestureName[] = [
  'Thumb_Up', 'Thumb_Down', 'Open_Palm', 'Closed_Fist', 'Pointing_Up', 'Victory', 'ILoveYou',
]

export const QUICK_GESTURE_DEFAULTS: Record<QuickGestureName, string> = {
  Thumb_Up: 'Yes, okay.',
  Thumb_Down: 'No.',
  Open_Palm: 'Please wait.',
  Closed_Fist: 'I need assistance.',
  Pointing_Up: 'Excuse me.',
  Victory: 'Thank you.',
  ILoveYou: 'I love you.',
}

export const GESTURE_CONFIDENCE_MIN = 0.72

export function findTopSupportedGesture(gestures: { categoryName: string; score: number }[][]): { name: QuickGestureName; score: number } | null {
  let best: { name: QuickGestureName; score: number } | null = null
  for (const hand of gestures) {
    for (const category of hand) {
      const name = category.categoryName as QuickGestureName
      if (!QUICK_GESTURE_NAMES.includes(name) || category.score < GESTURE_CONFIDENCE_MIN) continue
      if (!best || category.score > best.score) best = { name, score: category.score }
    }
  }
  return best
}

/** Requires a stable high-confidence gesture and a neutral interval before a repeat. */
export class GestureStabilityGate {
  private candidate: { name: QuickGestureName; since: number } | null = null
  private lastTriggered: QuickGestureName | null = null
  private readonly lastTriggerAt = new Map<QuickGestureName, number>()
  private releaseSince = 0
  private readonly stabilityMs: number
  private readonly releaseMs: number
  private readonly cooldownMs: number

  constructor(
    stabilityMs = 650,
    releaseMs = 450,
    cooldownMs = 1000,
  ) {
    this.stabilityMs = stabilityMs
    this.releaseMs = releaseMs
    this.cooldownMs = cooldownMs
  }

  reset(): void {
    this.candidate = null
    this.lastTriggered = null
    this.lastTriggerAt.clear()
    this.releaseSince = 0
  }

  observe(match: { name: QuickGestureName; score: number } | null, now: number): { trigger: QuickGestureName | null } {
    if (!match || match.score < GESTURE_CONFIDENCE_MIN) {
      if (!this.releaseSince) this.releaseSince = now
      if (now - this.releaseSince >= this.releaseMs) {
        this.candidate = null
        this.lastTriggered = null
      }
      return { trigger: null }
    }

    if (this.releaseSince && now - this.releaseSince >= this.releaseMs) {
      this.candidate = null
      this.lastTriggered = null
    }
    this.releaseSince = 0
    if (!this.candidate || this.candidate.name !== match.name) this.candidate = { name: match.name, since: now }
    if (now - this.candidate.since < this.stabilityMs || this.lastTriggered === match.name) return { trigger: null }
    if (now - (this.lastTriggerAt.get(match.name) ?? Number.NEGATIVE_INFINITY) < this.cooldownMs) return { trigger: null }
    this.lastTriggered = match.name
    this.lastTriggerAt.set(match.name, now)
    return { trigger: match.name }
  }
}
