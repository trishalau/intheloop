import { FilesetResolver, FaceLandmarker, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { StandardAslRequest, StandardAslResponse } from './standardAsl.protocol'

const BASE = import.meta.env.BASE_URL
const asset = (path: string) => new URL(`${BASE}signbridge/${path}`, self.location.origin).href
const FRAME_POINTS = 543
const FRAME_CHANNELS = 3
const POSE_SOURCE = [11, 13, 15, 12, 14, 16, 23, 24]
const POSE_TARGET = [500, 502, 504, 501, 503, 505, 512, 513]

let face: FaceLandmarker | null = null
let hands: HandLandmarker | null = null
let pose: PoseLandmarker | null = null

function announce(message: StandardAslResponse): void {
  self.postMessage(message)
}

async function readModel(path: string): Promise<Uint8Array> {
  const response = await fetch(asset(path))
  if (!response.ok) throw new Error(`A SignBridge landmark model could not load (HTTP ${response.status}).`)
  return new Uint8Array(await response.arrayBuffer())
}

function putLandmarks(frame: Float32Array, start: number, points: readonly { x: number; y: number; z: number }[], count: number): void {
  for (let index = 0; index < Math.min(points.length, count); index += 1) {
    const point = points[index]
    const offset = (start + index) * FRAME_CHANNELS
    frame[offset] = point.x
    frame[offset + 1] = point.y
    frame[offset + 2] = point.z
  }
}

async function initialize(): Promise<void> {
  try {
    announce({ type: 'status', message: 'Loading face, hand and body tracking…' })
    const fileset = await FilesetResolver.forVisionTasks(asset('vendor/mediapipe/wasm/'))
    const [faceBytes, handBytes, poseBytes] = await Promise.all([
      readModel('vendor/mediapipe/models/face_landmarker.task'),
      readModel('vendor/mediapipe/models/hand_landmarker.task'),
      readModel('vendor/mediapipe/models/pose_landmarker_lite.task'),
    ])

    const [faceTask, handTask, poseTask] = await Promise.all([
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: faceBytes, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: false,
      }),
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: handBytes, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 2,
      }),
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: poseBytes, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numPoses: 1,
        outputSegmentationMasks: false,
      }),
    ])
    face = faceTask
    hands = handTask
    pose = poseTask
    announce({ type: 'landmarks-ready' })
  } catch (error) {
    announce({ type: 'error', message: error instanceof Error ? error.message : 'The pretrained ASL model could not be loaded.' })
  }
}

function detect(bitmap: ImageBitmap, timestamp: number): void {
  if (!face || !hands || !pose) {
    bitmap.close()
    return
  }
  const startedAt = performance.now()
  try {
    const timeMs = Math.max(0, Math.round(timestamp))
    const faceResult = face.detectForVideo(bitmap, timeMs)
    const handResult = hands.detectForVideo(bitmap, timeMs)
    const poseResult = pose.detectForVideo(bitmap, timeMs)
    const frame = new Float32Array(FRAME_POINTS * FRAME_CHANNELS).fill(Number.NaN)

    const facePoints = faceResult.faceLandmarks[0]
    if (facePoints) putLandmarks(frame, 0, facePoints, 468)

    const posePoints = poseResult.landmarks[0]
    if (posePoints) {
      for (let index = 0; index < POSE_SOURCE.length; index += 1) {
        const point = posePoints[POSE_SOURCE[index]]
        if (point) putLandmarks(frame, POSE_TARGET[index], [point], 1)
      }
    }

    for (let index = 0; index < handResult.landmarks.length; index += 1) {
      const points = handResult.landmarks[index]
      // MediaPipe handedness assumes a mirrored input; the camera stream itself
      // is unmirrored, so use the same side correction as Teach My Signs.
      const label = handResult.handedness[index]?.[0]?.categoryName
      const slotStart = label === 'Left' ? 522 : 468
      putLandmarks(frame, slotStart, points, 21)
    }

    const facePresent = Boolean(facePoints?.length)
    const posePresent = Boolean(posePoints?.length)
    announce({
      type: 'frame',
      frame,
      timestamp,
      elapsedMs: performance.now() - startedAt,
      hands: handResult.landmarks.length,
      face: facePresent,
      pose: posePresent,
    })
    // Only the compact 543-point frame is returned; raw camera pixels stay in this worker.
  } catch (error) {
    announce({ type: 'error', message: error instanceof Error ? error.message : 'Could not read this camera frame.' })
  } finally {
    bitmap.close()
  }
}

self.onmessage = (event: MessageEvent<StandardAslRequest>) => {
  const message = event.data
  if (message.type === 'init') void initialize()
  else if (message.type === 'frame') detect(message.bitmap, message.timestamp)
  else if (message.type === 'close') {
    face?.close()
    hands?.close()
    pose?.close()
    face = null
    hands = null
    pose = null
  }
}
