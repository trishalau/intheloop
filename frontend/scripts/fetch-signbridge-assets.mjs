import { createHash } from 'node:crypto'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const vendor = join(root, 'public', 'signbridge', 'vendor')
const model = {
  url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  bytes: 7819105,
  sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
}

const response = await fetch(model.url)
if (!response.ok) throw new Error(`MediaPipe model download failed: HTTP ${response.status}`)
const body = Buffer.from(await response.arrayBuffer())
const digest = createHash('sha256').update(body).digest('hex')
if (body.byteLength !== model.bytes || digest !== model.sha256) {
  throw new Error('MediaPipe model did not match the pinned size and SHA-256')
}
const taskPath = join(vendor, 'mediapipe', 'models', 'hand_landmarker.task')
await mkdir(dirname(taskPath), { recursive: true })
await writeFile(taskPath, body)

for (const file of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
  const from = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm', file)
  const to = join(vendor, 'mediapipe', 'wasm', file)
  await mkdir(dirname(to), { recursive: true })
  await copyFile(from, to)
}

console.log('Prepared the pinned MediaPipe hand model and local WASM runtime.')
