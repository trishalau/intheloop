import { describe, expect, it, vi } from 'vitest'
import { copyToClipboard, formatDuration, formatTimestamp, uid, vibrate } from '@/utils/helpers'
import audioService from '@/services/audioService'
import cameraService from '@/services/cameraService'
import textToSpeechService from '@/services/textToSpeechService'
import activityService from '@/services/activityService'
import storageService from '@/services/storageService'
import { MODULES, FLAGSHIP_MODULES, EVERYDAY_MODULES, getModule } from '@/config/modules'

describe('module configuration', () => {
  it('defines all seven modules', () => {
    expect(MODULES).toHaveLength(7)
  })

  it('has unique routes and ids', () => {
    const routes = MODULES.map((m) => m.route)
    const ids = MODULES.map((m) => m.id)
    expect(new Set(routes).size).toBe(7)
    expect(new Set(ids).size).toBe(7)
  })

  it('splits three flagship and four everyday modules', () => {
    expect(FLAGSHIP_MODULES).toHaveLength(3)
    expect(EVERYDAY_MODULES).toHaveLength(4)
  })

  it('looks up modules by id', () => {
    expect(getModule('hear-home').name).toBe('HearHome')
    expect(() => getModule('nope' as never)).toThrow()
  })
})

describe('storage service', () => {
  it('round-trips values and falls back safely', () => {
    storageService.set('test:key', { a: 1 })
    expect(storageService.get('test:key', null)).toEqual({ a: 1 })
    expect(storageService.get('test:missing', 'fallback')).toBe('fallback')
    storageService.remove('test:key')
    expect(storageService.get('test:key', null)).toBeNull()
  })
})

describe('activity service', () => {
  it('records, lists and deletes genuine activity', () => {
    activityService.clearAll()
    const record = activityService.record({
      moduleId: 'hear-home',
      activityType: 'test',
      title: 'Test action',
      description: 'Something completed',
    })
    expect(activityService.getRecords()).toHaveLength(1)
    expect(record.title).toBe('Test action')
    expect(record.id).toBeTruthy()
    activityService.delete(record.id)
    expect(activityService.getRecords()).toHaveLength(0)
  })
})

describe('audio and camera services', () => {
  it('reports unsupported in jsdom without throwing', () => {
    // jsdom has no getUserMedia — services must degrade gracefully.
    expect(typeof navigator.mediaDevices?.getUserMedia).not.toBe('function')
    expect(audioService.isSupported()).toBe(false)
    expect(cameraService.isSupported()).toBe(false)
  })

  it('release() is safe when no stream is active', () => {
    expect(() => audioService.release()).not.toThrow()
    expect(() => cameraService.release()).not.toThrow()
  })
})

describe('text-to-speech service', () => {
  it('reports speaking status and voice helpers', () => {
    expect(typeof textToSpeechService.isSpeaking()).toBe('boolean')
    expect(Array.isArray(textToSpeechService.getVoices())).toBe(true)
    expect(() => textToSpeechService.stop()).not.toThrow()
  })
})

describe('helpers', () => {
  it('formats durations', () => {
    expect(formatDuration(0)).toBe('00:00')
    expect(formatDuration(65)).toBe('01:05')
    expect(formatDuration(3661)).toBe('1:01:01')
  })

  it('formats timestamps', () => {
    const iso = '2026-12-01T10:30:00Z'
    expect(formatTimestamp(iso, 'en')).toContain('Dec')
  })

  it('generates unique ids', () => {
    expect(uid()).not.toBe(uid())
  })

  it('vibrate returns false when unsupported', () => {
    expect(vibrate()).toBe(false)
  })

  it('copies text via clipboard when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    expect(await copyToClipboard('hello')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')
  })
})
