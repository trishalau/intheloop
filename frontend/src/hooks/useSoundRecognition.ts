/**
 * HearHome hook: wires the sound recognition pipeline to React state
 * with history persistence, notification emission and activity records.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import soundRecognitionService, {
  type PipelineStatus,
  type SoundEvent,
} from '@/services/soundRecognitionService'
import notificationService from '@/services/notificationService'
import activityService from '@/services/activityService'
import storageService from '@/services/storageService'

const HISTORY_KEY = 'hear-home:history'
const PREFS_KEY = 'hear-home:prefs'
const MAX_HISTORY = 100

export interface SoundPrefs {
  /** Disabled categories — no notifications or history for these. */
  disabledCategories: string[]
  showScores: boolean
}

export const DEFAULT_PREFS: SoundPrefs = {
  disabledCategories: [],
  showScores: false,
}

function loadSoundPrefs(): SoundPrefs {
  const saved = storageService.get<Partial<SoundPrefs>>(PREFS_KEY, {})
  const disabled = Array.isArray(saved.disabledCategories) ? saved.disabledCategories : []
  const ringingWasDisabled = disabled.includes('phone') && disabled.includes('timer')
  const disabledCategories = disabled.filter((category) => category !== 'phone' && category !== 'timer')
  if (ringingWasDisabled && !disabledCategories.includes('ringing')) disabledCategories.push('ringing')
  return { ...DEFAULT_PREFS, ...saved, disabledCategories }
}

export function useSoundRecognition() {
  const [status, setStatus] = useState<PipelineStatus>(soundRecognitionService.status)
  const [history, setHistory] = useState<SoundEvent[]>(() => storageService.get<SoundEvent[]>(HISTORY_KEY, []))
  const [latest, setLatest] = useState<SoundEvent | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [prefs, setPrefs] = useState<SoundPrefs>(loadSoundPrefs)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

  useEffect(() => {
    const unsubStatus = soundRecognitionService.onStatus(setStatus)
    const unsubEvent = soundRecognitionService.onEvent((event) => {
      if (prefsRef.current.disabledCategories.includes(event.category)) return
      setLatest(event)
      setHistory((prev) => {
        const next = [event, ...prev].slice(0, MAX_HISTORY)
        storageService.set(HISTORY_KEY, next)
        return next
      })
      // Full-screen presentation follows the global notification-style
      // setting (Settings → Notifications).
      notificationService.notify({
        title: event.category,
        body: event.hint,
        moduleId: 'hear-home',
        tone: 'success',
      })
      activityService.record({
        moduleId: 'hear-home',
        activityType: 'sound-detected',
        title: `Detected: ${event.category}`,
        description: event.hint || event.label,
        metadata: { score: event.score, label: event.label },
      })
    })
    return () => {
      unsubStatus()
      unsubEvent()
    }
  }, [])

  // Monitoring duration timer.
  useEffect(() => {
    if (status !== 'listening') return
    const started = Date.now() - elapsed * 1000
    const timer = setInterval(() => setElapsed((Date.now() - started) / 1000), 1000)
    return () => clearInterval(timer)
  }, [status]) // eslint-disable-line react-hooks/exhaustive-deps

  // Release everything when leaving the module.
  useEffect(() => {
    return () => {
      soundRecognitionService.stop()
    }
  }, [])

  const start = useCallback(() => soundRecognitionService.start(), [])
  const pause = useCallback(() => soundRecognitionService.pause(), [])
  const resume = useCallback(() => soundRecognitionService.resume(), [])
  const stop = useCallback(() => {
    if (soundRecognitionService.isRunning) {
      activityService.record({
        moduleId: 'hear-home',
        activityType: 'listening-session',
        title: 'Listening session ended',
        description: `HearHome was listening for ${Math.max(1, Math.round(elapsed / 60))} min.`,
        metadata: { seconds: Math.round(elapsed) },
      })
    }
    soundRecognitionService.stop()
    setElapsed(0)
  }, [elapsed])

  const updatePrefs = useCallback((patch: Partial<SoundPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      storageService.set(PREFS_KEY, next)
      return next
    })
  }, [])

  const deleteEvent = useCallback((id: string) => {
    setHistory((prev) => {
      const next = prev.filter((e) => e.id !== id)
      storageService.set(HISTORY_KEY, next)
      return next
    })
  }, [])

  const clearHistory = useCallback(() => {
    setHistory([])
    storageService.remove(HISTORY_KEY)
  }, [])

  return {
    status,
    history,
    latest,
    elapsed,
    prefs,
    updatePrefs,
    start,
    pause,
    resume,
    stop,
    deleteEvent,
    clearHistory,
  }
}
