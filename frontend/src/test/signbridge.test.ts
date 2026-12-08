import { describe, expect, it } from 'vitest'
import { emptyFrame, LEFT_HAND_START, RIGHT_HAND_START } from '@/services/signbridge/ml/landmarks'
import { matchCustomSign, reviewCustomSignSamples, sequenceFromFrames, type CustomSign } from '@/services/signbridge/customSignModel'

function makeSignFrames(side: 'left' | 'right', scale: number, offset: number) {
  return Array.from({ length: 18 }, (_, frameIndex) => {
    const frame = emptyFrame()
    const start = side === 'left' ? LEFT_HAND_START : RIGHT_HAND_START
    const progress = frameIndex / 17
    const wristX = (side === 'left' ? 0.65 : 0.35) + (side === 'left' ? -1 : 1) * progress * 0.08 * scale + offset
    const wristY = 0.58 + progress * 0.04 * scale

    for (let pointIndex = 0; pointIndex < 21; pointIndex += 1) {
      const finger = pointIndex % 5
      const joint = Math.floor(pointIndex / 5)
      const mirroredX = (finger - 2) * 0.012 * scale * (side === 'left' ? -1 : 1)
      const x = wristX + mirroredX
      const y = wristY - joint * 0.018 * scale + (finger % 2) * 0.004 * scale
      const z = pointIndex * 0.001 * scale
      const index = (start + pointIndex) * 3
      frame[index] = x
      frame[index + 1] = y
      frame[index + 2] = z
    }
    return frame
  })
}

describe('SignBridge signer-independent matching', () => {
  it('uses the requested hand when both hands are visible', () => {
    const leftFrames = makeSignFrames('left', 1, 0)
    const rightFrames = makeSignFrames('right', 1.6, 0.04)
    const bothFrames = leftFrames.map((leftFrame, index) => {
      const frame = leftFrame.slice()
      const rightFrame = rightFrames[index]!
      for (let point = 0; point < 21 * 3; point += 1) {
        frame[RIGHT_HAND_START * 3 + point] = rightFrame[RIGHT_HAND_START * 3 + point]!
      }
      return frame
    })

    expect(sequenceFromFrames(bothFrames, 'left')).not.toEqual(sequenceFromFrames(bothFrames, 'right'))
  })

  it('can still record when the camera reports a hand on the opposite side', () => {
    expect(() => sequenceFromFrames(makeSignFrames('right', 1, 0), 'left')).not.toThrow()
  })

  it('matches the same one-handed sign across left/right hands and hand sizes', () => {
    const leftSample = sequenceFromFrames(makeSignFrames('left', 1, 0), 'left')
    const rightSample = sequenceFromFrames(makeSignFrames('right', 1, 0), 'right')
    const differentSignerLeft = sequenceFromFrames(makeSignFrames('left', 1.4, -0.08), 'left')
    const sign: CustomSign = {
      id: 'custom-thanks',
      label: 'Thank you',
      handMode: 'one',
      sampleHandSides: ['left', 'right'],
      samples: [leftSample, rightSample],
      createdAt: '2026-01-01T00:00:00.000Z',
    }

    expect(matchCustomSign(differentSignerLeft, [sign], 'left')?.sign.id).toBe(sign.id)
    const weakSequence = differentSignerLeft.map((row) => row.map((value, index) => index < 67 ? value + 1 : value))
    expect(matchCustomSign(weakSequence, [sign], 'left')).toBeNull()

    const unrelatedTemplate = leftSample.map((row) => row.map((value, index) => index < 67 ? value + 1 : value))
    const noisyWrongSign: CustomSign = {
      ...sign,
      id: 'custom-wrong',
      label: 'Wrong sign',
      sampleHandSides: ['left', 'left', 'left', 'right', 'right', 'right'],
      // A single close example among unrelated examples is not a trainable sign.
      samples: [differentSignerLeft, unrelatedTemplate, unrelatedTemplate, unrelatedTemplate, unrelatedTemplate, unrelatedTemplate],
    }
    expect(reviewCustomSignSamples(noisyWrongSign.samples, noisyWrongSign.sampleHandSides).consistent).toBe(false)

    const similarlyTrainedSign = { ...sign, id: 'custom-hi', label: 'Hi' }
    expect(matchCustomSign(differentSignerLeft, [sign, similarlyTrainedSign], 'left')).toBeNull()
    expect(reviewCustomSignSamples([leftSample, rightSample], ['left', 'right']).consistent).toBe(true)
  })
})
