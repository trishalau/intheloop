/**
 * Activity service — records genuine completed user actions only.
 * Stored locally in Phase 1 (guest mode). No transcripts or media saved.
 */

import type { ActivityRecord } from '@/types'
import { uid } from '@/utils/helpers'
import storageService from './storageService'

const KEY = 'activity'
const MAX_RECORDS = 200

type Listener = () => void

const activityService = {
  listeners: new Set<Listener>(),

  getRecords(): ActivityRecord[] {
    return storageService.get<ActivityRecord[]>(KEY, [])
  },

  /** Record a completed action. Returns the created record. */
  record(input: {
    moduleId: ActivityRecord['moduleId']
    activityType: string
    title: string
    description?: string
    metadata?: ActivityRecord['metadata']
  }): ActivityRecord {
    const record: ActivityRecord = {
      id: uid(),
      moduleId: input.moduleId,
      activityType: input.activityType,
      title: input.title,
      description: input.description ?? '',
      timestamp: new Date().toISOString(),
      metadata: input.metadata,
    }
    const next = [record, ...this.getRecords()].slice(0, MAX_RECORDS)
    storageService.set(KEY, next)
    this.listeners.forEach((l) => l())
    return record
  },

  delete(id: string) {
    const next = this.getRecords().filter((r) => r.id !== id)
    storageService.set(KEY, next)
    this.listeners.forEach((l) => l())
  },

  clearAll() {
    storageService.remove(KEY)
    this.listeners.forEach((l) => l())
  },

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  },
}

export default activityService
