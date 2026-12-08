import { describe, expect, it } from 'vitest'
import { findTopSupportedGesture, GestureStabilityGate, QUICK_GESTURE_DEFAULTS, QUICK_GESTURE_NAMES } from '@/services/signbridge/quickGestures'

describe('Quick Gestures', () => {
  it('contains the seven built-in MediaPipe categories and phrase defaults', () => {
    expect(QUICK_GESTURE_NAMES).toHaveLength(7)
    expect(QUICK_GESTURE_DEFAULTS).toMatchObject({
      Thumb_Up: 'Yes, okay.',
      Thumb_Down: 'No.',
      Open_Palm: 'Please wait.',
      Closed_Fist: 'I need assistance.',
      Pointing_Up: 'Excuse me.',
      Victory: 'Thank you.',
      ILoveYou: 'I love you.',
    })
  })

  it('chooses the highest-confidence supported category and ignores low scores and unknown labels', () => {
    expect(findTopSupportedGesture([
      [{ categoryName: 'Thumb_Up', score: 0.74 }],
      [{ categoryName: 'Victory', score: 0.91 }],
      [{ categoryName: 'Open_Palm', score: 0.51 }],
      [{ categoryName: 'Unknown', score: 0.99 }],
    ])).toEqual({ name: 'Victory', score: 0.91 })
    expect(findTopSupportedGesture([[{ categoryName: 'Thumb_Up', score: 0.4 }]])).toBeNull()
  })

  it('waits for a stable gesture and suppresses repeats until the hand is released', () => {
    const gate = new GestureStabilityGate(650, 450)
    const thumbUp = { name: 'Thumb_Up' as const, score: 0.9 }
    expect(gate.observe(thumbUp, 1000).trigger).toBeNull()
    expect(gate.observe(thumbUp, 1500).trigger).toBeNull()
    expect(gate.observe(thumbUp, 1650).trigger).toBe('Thumb_Up')
    expect(gate.observe(thumbUp, 2400).trigger).toBeNull()
    gate.observe(null, 2500)
    gate.observe(null, 2949)
    expect(gate.observe(thumbUp, 3000).trigger).toBeNull()
    expect(gate.observe(thumbUp, 3650).trigger).toBe('Thumb_Up')
  })

  it('restarts the stability interval when the detected gesture changes', () => {
    const gate = new GestureStabilityGate(650, 450)
    gate.observe({ name: 'Thumb_Up', score: 0.9 }, 1000)
    gate.observe({ name: 'Victory', score: 0.9 }, 1500)
    expect(gate.observe({ name: 'Victory', score: 0.9 }, 2149).trigger).toBeNull()
    expect(gate.observe({ name: 'Victory', score: 0.9 }, 2150).trigger).toBe('Victory')
  })

  it('applies a repeat cooldown after the user releases a gesture', () => {
    const gate = new GestureStabilityGate(650, 450, 1400)
    const gesture = { name: 'Thumb_Up' as const, score: 0.9 }
    gate.observe(gesture, 1000)
    expect(gate.observe(gesture, 1650).trigger).toBe('Thumb_Up')
    gate.observe(null, 1700)
    gate.observe(null, 2150)
    gate.observe(gesture, 2200)
    expect(gate.observe(gesture, 2850).trigger).toBeNull()
    expect(gate.observe(gesture, 3050).trigger).toBe('Thumb_Up')
  })
})
