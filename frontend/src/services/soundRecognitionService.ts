/**
 * Environmental sound recognition service — PHASE 2 (YAMNet).
 * Phase 1: availability detection only. No classification is performed,
 * and no fake sound labels are ever produced.
 */

export interface SoundDetection {
  label: string
  confidence: number
  timestamp: string
}

export default {
  /** Server-side YAMNet classification arrives with Phase 2. */
  available: false,
  plannedModel: 'YAMNet',
} as const
