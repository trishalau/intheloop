/**
 * Shared camera hook — the camera is only started by an explicit user action
 * (attach to a <video> element then call start()). Released on unmount.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import cameraService from '@/services/cameraService'
import notificationService from '@/services/notificationService'
import type { CameraState } from '@/services/cameraService'

export interface UseCameraResult {
  cameraState: CameraState
  supported: boolean
  start: (videoEl?: HTMLVideoElement | null) => Promise<boolean>
  stop: () => void
  flip: () => Promise<boolean>
  attach: (videoEl: HTMLVideoElement | null) => void
}

export function useCamera(): UseCameraResult {
  const [cameraState, setCameraState] = useState<CameraState>(cameraService.state)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const supported = cameraService.isSupported()

  useEffect(() => {
    const unsub = cameraService.onState(setCameraState)
    return () => {
      unsub()
    }
  }, [])

  // Release the camera when leaving the module.
  useEffect(() => {
    return () => {
      cameraService.release()
    }
  }, [])

  const attach = useCallback((videoEl: HTMLVideoElement | null) => {
    videoRef.current = videoEl
    const stream = cameraService.getStream()
    if (videoEl && stream && videoEl.srcObject !== stream) {
      videoEl.srcObject = stream
      void videoEl.play().catch(() => undefined)
    }
  }, [])

  const bindStream = useCallback((stream: MediaStream) => {
    const el = videoRef.current
    if (el) {
      el.srcObject = stream
      void el.play().catch(() => undefined)
    }
  }, [])

  const start = useCallback(async () => {
    try {
      const stream = await cameraService.start()
      bindStream(stream)
      return true
    } catch {
      const state = cameraService.state
      notificationService.notify({
        title: state === 'denied' ? 'Camera blocked' : 'Camera unavailable',
        body: 'You can allow camera access in your browser settings.',
        tone: 'info',
      })
      return false
    }
  }, [bindStream])

  const stop = useCallback(() => {
    const el = videoRef.current
    if (el) el.srcObject = null
    cameraService.release()
  }, [])

  const flip = useCallback(async () => {
    try {
      const stream = await cameraService.flip()
      bindStream(stream)
      return true
    } catch {
      return false
    }
  }, [bindStream])

  return { cameraState, supported, start, stop, flip, attach }
}
