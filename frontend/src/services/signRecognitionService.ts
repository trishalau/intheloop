/**
 * Sign recognition service — PHASE 4 (MediaPipe + TensorFlow).
 * Phase 1: availability detection only. No sign is ever "recognised" here.
 */

export interface SignDetection {
  sign: string
  confidence: number
  timestamp: string
}

export default {
  /** Landmark extraction and BIM sign classification arrive in Phase 4. */
  available: false,
  plannedStack: 'MediaPipe landmarks + TensorFlow sequence model',
} as const
