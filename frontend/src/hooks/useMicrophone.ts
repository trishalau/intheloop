/**
 * Shared microphone hook — one owner of the mic per component lifetime.
 * Releases the stream when the component unmounts or stop() is called.
 */
import { useCallback, useEffect, useState } from 'react'
import audioService from '@/services/audioService'
import notificationService from '@/services/notificationService'
import type { MicState } from '@/services/audioService'

export interface UseMicrophoneResult {
  micState: MicState
  start: () => Promise<boolean>
  stop: () => void
  supported: boolean
}

export function useMicrophone(): UseMicrophoneResult {
  const [micState, setMicState] = useState<MicState>(audioService.state)
  const supported = audioService.isSupported()

  useEffect(() => {
    const unsub = audioService.onState(setMicState)
    return () => {
      unsub()
    }
  }, [])

  // Always release the microphone when leaving the module.
  useEffect(() => {
    return () => {
      audioService.release()
    }
  }, [])

  const start = useCallback(async () => {
    try {
      await audioService.acquire()
      return true
    } catch {
      const state = audioService.state
      notificationService.notify({
        title: state === 'denied' ? 'Microphone blocked' : 'Microphone unavailable',
        body: 'You can allow microphone access in your browser settings.',
        tone: 'info',
      })
      return false
    }
  }, [])

  const stop = useCallback(() => {
    audioService.release()
  }, [])

  return { micState, start, stop, supported }
}
