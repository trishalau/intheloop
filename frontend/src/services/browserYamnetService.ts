/**
 * HearHome's YAMNet runtime. The model and inference run in the browser, so
 * sound detection does not wait for the Render API to wake or load TensorFlow.
 */

import type { GraphModel } from '@tensorflow/tfjs'

const MODEL_PATH = '/models/yamnet/model.json'
const MODEL_CACHE = 'indexeddb://intheloop-yamnet-v1'
const TARGET_SAMPLE_RATE = 16_000
const DEFAULT_MIN_SCORE = 0.20
const CATEGORY_MIN_SCORES: Record<string, number> = {
  knock: 0.12,
  doorbell: 0.12,
  phone: 0.10,
  timer: 0.05,
}
const TIMER_CLOCK_MIN_SCORE = 0.015
const TIMER_ALARM_MIN_SCORE = 0.05
const TIMER_RINGTONE_MAX_SCORE = 0.10

const CATEGORY_LABELS: Record<string, string[]> = {
  doorbell: ['Doorbell'],
  knock: ['Knock', 'Door'],
  phone: ['Ringtone'],
  timer: ['Alarm clock'],
  alarm: ['Alarm', 'Buzzer', 'Smoke detector, smoke alarm', 'Fire alarm', 'Car alarm', 'Siren', 'Civil defense siren'],
  microwave: ['Microwave oven', 'Buzz'],
  appliance: ['Blender', 'Vacuum cleaner', 'Hair dryer', 'Electric shaver, electric razor', 'Mechanical fan', 'Sink (filling or washing)', 'Bathtub (filling or washing)', 'Toilet flush'],
  water: ['Water tap, faucet', 'Water', 'Gurgling', 'Stream', 'Waterfall', 'Ocean', 'Trickle, dribble'],
  speech: ['Speech', 'Conversation', 'Child speech, kid speaking', 'Narration, monologue', 'Babbling', 'Whispering', 'Hubbub, speech noise, speech babble'],
  laughter: ['Laughter', 'Giggle', 'Baby laughter', 'Chuckle, chortle'],
  baby_crying: ['Baby cry, infant cry', 'Crying, sobbing', 'Wail, moan'],
  dog: ['Dog', 'Bark', 'Yip', 'Howl', 'Bow-wow', 'Growling', 'Whimper (dog)'],
  cat: ['Cat', 'Meow', 'Purr', 'Hiss', 'Caterwaul'],
  vehicle_horn: ['Vehicle horn, car horn, honking', 'Air horn, truck horn', 'Train horn', 'Bicycle bell'],
  rain: ['Rain', 'Raindrop', 'Rain on surface', 'Thunder', 'Thunderstorm'],
}

const CATEGORY_HINTS: Record<string, string> = {
  doorbell: 'Someone may be at the door.',
  knock: 'Someone may be knocking at the door.',
  ringing: 'A phone or timer may be ringing.',
  alarm: 'An alarm or buzzer may be going off.',
  microwave: 'A microwave may be running or finished.',
  appliance: 'A household appliance may be running.',
  water: 'Water may be running somewhere.',
  speech: 'People may be talking nearby.',
  laughter: 'Someone may be laughing.',
  baby_crying: 'A baby may be crying.',
  dog: 'A dog may be barking nearby.',
  cat: 'A cat may be meowing nearby.',
  vehicle_horn: 'A vehicle horn may have sounded outside.',
  rain: 'It may be raining outside.',
}

export interface BrowserSoundDetection {
  model: 'yamnet'
  available: true
  inference_ms: number
  sample_rate: number
  samples: number
  detected: { category: string; score: number; hint: string }[]
  top_labels: { label: string; score: number }[]
  min_score: number
}

let modelPromise: Promise<GraphModel> | null = null
let decodeContext: AudioContext | null = null
let classNamesPromise: Promise<string[]> | null = null

async function getModel(): Promise<GraphModel> {
  if (!modelPromise) {
    modelPromise = (async () => {
      const tf = await import('@tensorflow/tfjs')
      const webglReady = await tf.setBackend('webgl').catch(() => false)
      if (!webglReady) await tf.setBackend('cpu')
      await tf.ready()

      // Keep a browser-local copy after the first visit. If IndexedDB is
      // unavailable or storage is full, the same-origin static model still
      // loads and can use normal HTTP caching.
      try {
        return await tf.loadGraphModel(MODEL_CACHE)
      } catch {
        const loaded = await tf.loadGraphModel(MODEL_PATH)
        try {
          await loaded.save(MODEL_CACHE)
        } catch {
          // Model inference works without persistent browser storage.
        }
        return loaded
      }
    })().catch((error) => {
      modelPromise = null
      throw error
    })
  }
  return modelPromise
}

async function getClassNames(): Promise<string[]> {
  if (!classNamesPromise) {
    classNamesPromise = fetch('/models/yamnet/yamnet_class_map.csv')
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load the YAMNet class map.')
        const csv = await response.text()
        return csv.split(/\r?\n/).slice(1).filter(Boolean).map((line) => {
          const columns: string[] = []
          let value = ''
          let quoted = false
          for (let i = 0; i < line.length; i++) {
            const char = line[i]
            if (char === '"' && quoted && line[i + 1] === '"') {
              value += '"'
              i++
            } else if (char === '"') quoted = !quoted
            else if (char === ',' && !quoted) {
              columns.push(value)
              value = ''
            } else value += char
          }
          columns.push(value)
          return columns[2] ?? ''
        })
      })
      .catch((error) => {
        classNamesPromise = null
        throw error
      })
  }
  return classNamesPromise
}

function getDecodeContext(): AudioContext {
  if (!decodeContext) {
    const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Context) throw new Error('Audio decoding is not supported by this browser.')
    decodeContext = new Context()
  }
  return decodeContext
}

async function decodeMono16k(blob: Blob): Promise<Float32Array> {
  const decoded = await getDecodeContext().decodeAudioData(await blob.arrayBuffer())
  const mono = new Float32Array(decoded.length)
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const samples = decoded.getChannelData(channel)
    for (let i = 0; i < samples.length; i++) mono[i] += samples[i] / decoded.numberOfChannels
  }
  if (decoded.sampleRate === TARGET_SAMPLE_RATE) return mono
  const targetLength = Math.floor(mono.length * TARGET_SAMPLE_RATE / decoded.sampleRate)
  const resampled = new Float32Array(targetLength)
  const ratio = decoded.sampleRate / TARGET_SAMPLE_RATE
  for (let i = 0; i < targetLength; i++) {
    const sourcePosition = i * ratio
    const left = Math.floor(sourcePosition)
    const fraction = sourcePosition - left
    const a = mono[left] ?? 0
    const b = mono[Math.min(left + 1, mono.length - 1)] ?? a
    resampled[i] = Math.max(-1, Math.min(1, a + (b - a) * fraction))
  }
  return resampled
}

function looksLikeChime(waveform: Float32Array): boolean {
  const sampleRate = TARGET_SAMPLE_RATE
  const frameSize = Math.round(sampleRate * 0.04)
  const hopSize = Math.round(sampleRate * 0.02)
  if (waveform.length < frameSize * 6) return false

  const frames: { rms: number; peakHz: number; tonalRatio: number }[] = []
  let maxRms = 0
  const fftSize = 1024
  for (let start = 0; start + frameSize <= waveform.length; start += hopSize) {
    let squareSum = 0
    for (let i = 0; i < frameSize; i++) squareSum += waveform[start + i] ** 2
    const rms = Math.sqrt(squareSum / frameSize)
    maxRms = Math.max(maxRms, rms)

    const real = new Float64Array(fftSize)
    const imaginary = new Float64Array(fftSize)
    for (let i = 0; i < frameSize; i++) {
      real[i] = waveform[start + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (frameSize - 1)))
    }
    // Radix-2 FFT, with a little zero padding for speed and frequency bins.
    for (let i = 1, j = 0; i < fftSize; i++) {
      let bit = fftSize >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) {
        ;[real[i], real[j]] = [real[j], real[i]]
        ;[imaginary[i], imaginary[j]] = [imaginary[j], imaginary[i]]
      }
    }
    for (let size = 2; size <= fftSize; size <<= 1) {
      const angle = -2 * Math.PI / size
      const stepReal = Math.cos(angle)
      const stepImaginary = Math.sin(angle)
      for (let offset = 0; offset < fftSize; offset += size) {
        let twiddleReal = 1
        let twiddleImaginary = 0
        for (let k = 0; k < size / 2; k++) {
          const even = offset + k
          const odd = even + size / 2
          const oddReal = real[odd] * twiddleReal - imaginary[odd] * twiddleImaginary
          const oddImaginary = real[odd] * twiddleImaginary + imaginary[odd] * twiddleReal
          real[odd] = real[even] - oddReal
          imaginary[odd] = imaginary[even] - oddImaginary
          real[even] += oddReal
          imaginary[even] += oddImaginary
          const nextReal = twiddleReal * stepReal - twiddleImaginary * stepImaginary
          twiddleImaginary = twiddleReal * stepImaginary + twiddleImaginary * stepReal
          twiddleReal = nextReal
        }
      }
    }

    let peakPower = 0
    let totalPower = 0
    let peakHz = 0
    for (let bin = 1; bin <= fftSize / 2; bin++) {
      const hz = bin * sampleRate / fftSize
      if (hz < 350 || hz > 3000) continue
      const power = Math.hypot(real[bin], imaginary[bin])
      totalPower += power
      if (power > peakPower) {
        peakPower = power
        peakHz = hz
      }
    }
    frames.push({ rms, peakHz, tonalRatio: peakPower / (totalPower + 1e-8) })
  }
  if (maxRms < 0.005) return false

  const notes: number[] = []
  let run: number[] = []
  let lastFrameActive = false
  for (const frame of frames) {
    const active = frame.rms >= Math.max(0.003, maxRms * 0.12) && frame.tonalRatio >= 0.24
    const sameNote = run.length > 0 && Math.abs(frame.peakHz / (run.reduce((a, b) => a + b, 0) / run.length) - 1) <= 0.12
    if (active && lastFrameActive && sameNote) run.push(frame.peakHz)
    else {
      if (run.length >= 5) notes.push(run.sort((a, b) => a - b)[Math.floor(run.length / 2)])
      run = active ? [frame.peakHz] : []
    }
    lastFrameActive = active
  }
  if (run.length >= 5) notes.push(run.sort((a, b) => a - b)[Math.floor(run.length / 2)])
  if (notes.length < 2 || notes.length > 3) return false
  return notes.slice(1).some((note, index) => Math.abs(note / notes[index] - 1) >= 0.12)
}

function categoryResults(classNames: string[], frameScores: Float32Array, frameCount: number, waveform: Float32Array): BrowserSoundDetection {
  const classCount = classNames.length
  const meanScores = new Float32Array(classCount)
  const peakScores = new Float32Array(classCount)
  for (let frame = 0; frame < frameCount; frame++) {
    for (let classIndex = 0; classIndex < classCount; classIndex++) {
      const score = frameScores[frame * classCount + classIndex] ?? 0
      meanScores[classIndex] += score / Math.max(1, frameCount)
      peakScores[classIndex] = Math.max(peakScores[classIndex], score)
    }
  }
  const indexByLabel = new Map(classNames.map((label, index) => [label, index]))
  const categoryScores = new Map<string, number>()
  for (const [category, labels] of Object.entries(CATEGORY_LABELS)) {
    for (const label of labels) {
      const index = indexByLabel.get(label)
      if (index === undefined) continue
      const score = category === 'knock' || category === 'doorbell' ? peakScores[index] : meanScores[index]
      categoryScores.set(category, Math.max(categoryScores.get(category) ?? 0, score))
    }
  }

  const clockIndices = classNames.flatMap((label, index) => label === 'Clock' || label === 'Alarm clock' ? [index] : [])
  const alarmIndices = classNames.flatMap((label, index) => label === 'Alarm' || label === 'Siren' ? [index] : [])
  const ringtoneIndex = indexByLabel.get('Ringtone')
  if (clockIndices.length && alarmIndices.length && ringtoneIndex !== undefined && frameCount > 1) {
    let timerSequenceScore = 0
    for (let frame = 0; frame < frameCount; frame++) {
      const priorStart = Math.max(0, frame - 10)
      const hadClock = clockIndices.some((index) => {
        for (let prior = priorStart; prior < frame; prior++) {
          if ((frameScores[prior * classCount + index] ?? 0) >= TIMER_CLOCK_MIN_SCORE) return true
        }
        return false
      })
      const alarm = Math.max(...alarmIndices.map((index) => frameScores[frame * classCount + index] ?? 0))
      const ringtone = frameScores[frame * classCount + ringtoneIndex] ?? 0
      if (hadClock && alarm >= TIMER_ALARM_MIN_SCORE && ringtone < TIMER_RINGTONE_MAX_SCORE) {
        timerSequenceScore = Math.max(timerSequenceScore, alarm)
      }
    }
    if (timerSequenceScore) categoryScores.set('timer', Math.max(categoryScores.get('timer') ?? 0, timerSequenceScore))
  }

  // YAMNet often labels a doorbell chime as an alarm, music or a sound effect.
  // Use the same short tonal-sequence check as the server classifier.
  const chimeLabels = new Set(['Doorbell', 'Chime', 'Beep, bleep', 'Sound effect', 'Alarm', 'Alarm clock', 'Music', 'Musical instrument'])
  const chimeEvidence = Math.max(0, ...classNames.flatMap((label, index) => chimeLabels.has(label) ? [peakScores[index]] : []))
  if (looksLikeChime(waveform) && chimeEvidence >= CATEGORY_MIN_SCORES.doorbell) {
    categoryScores.set('doorbell', Math.max(categoryScores.get('doorbell') ?? 0, chimeEvidence))
    categoryScores.delete('alarm')
    categoryScores.delete('timer')
  }

  const ringingScore = Math.max(categoryScores.get('phone') ?? 0, categoryScores.get('timer') ?? 0)
  if (ringingScore >= CATEGORY_MIN_SCORES.timer) {
    categoryScores.delete('doorbell')
    const explicitAlarmLabels = ['Smoke detector, smoke alarm', 'Fire alarm', 'Car alarm', 'Civil defense siren']
    const explicitAlarmScore = Math.max(0, ...explicitAlarmLabels.flatMap((label) => {
      const index = indexByLabel.get(label)
      return index === undefined ? [] : [meanScores[index]]
    }))
    if (explicitAlarmScore < DEFAULT_MIN_SCORE) categoryScores.delete('alarm')
  }

  const topLabels = [...meanScores.keys()]
    .map((index) => ({ label: classNames[index], score: meanScores[index] }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
  const detectedByCategory = new Map<string, number>()
  for (const [category, score] of categoryScores) {
    const threshold = CATEGORY_MIN_SCORES[category] ?? DEFAULT_MIN_SCORE
    if (score < threshold) continue
    const publicCategory = category === 'phone' || category === 'timer' ? 'ringing' : category
    detectedByCategory.set(publicCategory, Math.max(detectedByCategory.get(publicCategory) ?? 0, score))
  }
  const detected = [...detectedByCategory.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([category, score]) => ({ category, score: Number(score.toFixed(4)), hint: CATEGORY_HINTS[category] ?? '' }))

  return {
    model: 'yamnet',
    available: true,
    inference_ms: 0,
    sample_rate: TARGET_SAMPLE_RATE,
    samples: 0,
    detected,
    top_labels: topLabels,
    min_score: DEFAULT_MIN_SCORE,
  }
}

const browserYamnetService = {
  async load(): Promise<void> {
    await Promise.all([getModel(), getClassNames()])
  },

  async classify(blob: Blob): Promise<BrowserSoundDetection> {
    const [tf, model, classNames] = await Promise.all([
      import('@tensorflow/tfjs'),
      getModel(),
      getClassNames(),
    ])
    const waveform = await decodeMono16k(blob)
    const input = tf.tensor1d(waveform)
    const started = performance.now()
    let rawOutput: unknown
    try {
      rawOutput = await model.executeAsync(input, ['Identity:0'])
    } finally {
      input.dispose()
    }
    const scores = Array.isArray(rawOutput) ? rawOutput[0] : rawOutput
    if (!(scores instanceof tf.Tensor)) {
      tf.dispose(rawOutput as import('@tensorflow/tfjs').TensorContainer)
      throw new Error('YAMNet returned an unexpected result.')
    }
    const values = Float32Array.from(await scores.data())
    const frameCount = scores.shape[0] ?? 0
    const result = categoryResults(classNames, values, frameCount, waveform)
    result.inference_ms = Math.round((performance.now() - started) * 10) / 10
    result.samples = waveform.length
    tf.dispose(rawOutput as import('@tensorflow/tfjs').TensorContainer)
    return result
  },

  dispose() {
    void decodeContext?.close().catch(() => undefined)
    decodeContext = null
  },
}

export default browserYamnetService
