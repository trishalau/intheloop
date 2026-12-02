/**
 * Shared hook: subscribes to the mic service level with a throttled state
 * update rate the visualiser can keep up with.
 */
import { useEffect, useRef, useState } from 'react'
import audioService from '@/services/audioService'
import type { MicState } from '@/services/audioService'

export function useAudioLevel(throttleMs = 100): { level: number; micState: MicState } {
  const [level, setLevel] = useState(0)
  const [micState, setMicState] = useState<MicState>(audioService.state)
  const lastUpdate = useRef(0)
  const levelRef = useRef(0)

  useEffect(() => {
    const unsubLevel = audioService.onLevel((value) => {
      levelRef.current = value
      const now = performance.now()
      if (now - lastUpdate.current >= throttleMs) {
        lastUpdate.current = now
        setLevel(value)
      }
    })
    const unsubState = audioService.onState((s) => {
      setMicState(s)
      if (s !== 'active') setLevel(0)
    })
    return () => {
      unsubLevel()
      unsubState()
    }
  }, [throttleMs])

  return { level, micState }
}
