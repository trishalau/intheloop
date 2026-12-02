/** Hook for reading real activity records (genuine actions only). */
import { useEffect, useState } from 'react'
import activityService from '@/services/activityService'
import type { ActivityRecord } from '@/types'

export function useActivity(): {
  records: ActivityRecord[]
  record: typeof activityService.record
  remove: (id: string) => void
  clearAll: () => void
} {
  const [records, setRecords] = useState<ActivityRecord[]>(activityService.getRecords())

  useEffect(() => {
    const unsub = activityService.subscribe(() => setRecords(activityService.getRecords()))
    return () => {
      unsub()
    }
  }, [])

  return {
    records,
    record: activityService.record.bind(activityService),
    remove: (id: string) => activityService.delete(id),
    clearAll: () => activityService.clearAll(),
  }
}
