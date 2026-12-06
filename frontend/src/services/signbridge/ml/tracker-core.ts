/** Local one- or two-hand tracking for personal sign capture and recognition. */
import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'
import { assembleFrame, type DetectedHand } from './assemble'
import { assetUrl } from './assets'
import type { Frame } from './landmarks'

export type Delegate = 'GPU' | 'CPU'

export interface Tracker {
  delegate: Delegate
  detect(image: ImageBitmap | HTMLVideoElement, timestampMs: number): { frame: Frame; poses: number; hands: number }
  close(): void
}

const useModule = typeof document === 'undefined'

export async function createTracker(delegate: Delegate): Promise<Tracker> {
  const fileset = await FilesetResolver.forVisionTasks(assetUrl('mediapipeWasm'), useModule)
  const modelResponse = await fetch(assetUrl('handModel'))
  if (!modelResponse.ok) throw new Error(`The hand landmark model could not be loaded (HTTP ${modelResponse.status}).`)
  const modelAssetBuffer = new Uint8Array(await modelResponse.arrayBuffer())
  const landmarker = await HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
  })
  return {
    delegate,
    detect(image, timestampMs) {
      const result = landmarker.detectForVideo(image, timestampMs)
      const hands: DetectedHand[] = result.landmarks.map((landmarks, index) => ({
        points: (landmarks as NormalizedLandmark[]).map(({ x, y, z }) => ({ x, y, z })),
        label: result.handedness[index]?.[0]?.categoryName ?? '',
      }))
      return {
        frame: assembleFrame(hands),
        poses: hands.length > 0 ? 1 : 0,
        hands: hands.length,
      }
    },
    close: () => landmarker.close(),
  }
}
