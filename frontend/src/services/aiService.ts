/**
 * AI service — backend-mediated access to Gemini.
 * Keys live only on the backend; this client never handles credentials.
 * Phase 1: capability probing only. No AI results are fabricated.
 */

import { api } from './api'

export interface AiCapabilities {
  gemini: boolean
  database: boolean
}

export default {
  /** Fetch actual backend AI capabilities (no assumptions). */
  async getCapabilities(signal?: AbortSignal): Promise<AiCapabilities | null> {
    try {
      const caps = await api.capabilities(signal)
      return { gemini: caps.gemini, database: caps.database }
    } catch {
      return null
    }
  },

  /** Whether a specific AI feature is implemented on the backend. */
  async isFeatureAvailable(feature: string, signal?: AbortSignal): Promise<boolean> {
    try {
      const caps = await api.capabilities(signal)
      return caps.features?.[feature] === true
    } catch {
      return false
    }
  },
}
