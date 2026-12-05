import { describe, expect, it } from 'vitest'
import { isValidQueueInput, matchQueue, normaliseQueueId, parseAnnouncement } from '@/utils/queueMatching'

describe('queue id normalisation', () => {
  it('normalises separators and case', () => {
    expect(normaliseQueueId('a 105')).toBe('A105')
    expect(normaliseQueueId(' A-105 ')).toBe('A105')
    expect(normaliseQueueId('007')).toBe('007')
  })

  it('preserves leading zeroes', () => {
    expect(normaliseQueueId('007')).toBe('007')
    const parsed = parseAnnouncement('calling number zero zero seven')
    expect(parsed.queueIds).toContain('7')
    // User 007 vs announced 7 — numeric equality, leading-zero difference
    const match = matchQueue('007', parsed)
    expect(['possible', 'confirmed']).toContain(match.verdict)
  })

  it('rejects invalid input', () => {
    expect(isValidQueueInput('')).toBe(false)
    expect(isValidQueueInput('A')).toBe(false)
    expect(isValidQueueInput('A105!')).toBe(false)
    expect(isValidQueueInput('105')).toBe(true)
    expect(isValidQueueInput('A105')).toBe(true)
  })
})

describe('announcement parsing', () => {
  it('parses compact alphanumeric forms', () => {
    expect(parseAnnouncement('Now serving A105').queueIds).toContain('A105')
  })

  it('parses English spoken digits', () => {
    expect(parseAnnouncement('calling A one zero five').queueIds).toContain('A105')
  })

  it('parses English compound numbers', () => {
    expect(parseAnnouncement('queue one hundred and five').queueIds).toContain('105')
    expect(parseAnnouncement('queue one fifteen').queueIds).toContain('115')
  })

  it('parses Malay spoken numbers', () => {
    expect(parseAnnouncement('nombor A satu kosong lima').queueIds).toContain('A105')
  })

  it('parses Malay compound numbers', () => {
    expect(parseAnnouncement('nombor seratus lima').queueIds).toContain('105')
  })

  it('parses Mandarin numerals', () => {
    expect(parseAnnouncement('叫号一百零五').queueIds).toContain('105')
  })

  it('extracts counter numbers separately', () => {
    const parsed = parseAnnouncement('number 105 please proceed to counter 3')
    expect(parsed.queueIds).toContain('105')
    expect(parsed.counters).toContain(3)
  })

  it('parses Malay counter phrases', () => {
    const parsed = parseAnnouncement('sila ke kaunter tiga')
    expect(parsed.counters).toContain(3)
    expect(parsed.queueIds).not.toContain('3') // counter ≠ queue number
  })

  it('handles multiple numbers in one announcement', () => {
    const parsed = parseAnnouncement('numbers 24 and 25 please come to counter 2')
    expect(parsed.queueIds).toContain('24')
    expect(parsed.queueIds).toContain('25')
    expect(parsed.counters).toContain(2)
  })
})

describe('matching rules', () => {
  it('confirms exact alphanumeric matches', () => {
    expect(matchQueue('A105', parseAnnouncement('now serving A105')).verdict).toBe('confirmed')
    expect(matchQueue('A105', parseAnnouncement('A one zero five')).verdict).toBe('confirmed')
  })

  it('confirms exact numeric matches', () => {
    expect(matchQueue('105', parseAnnouncement('calling one hundred five')).verdict).toBe('confirmed')
  })

  it('rejects different prefixes (A105 vs B105)', () => {
    expect(matchQueue('A105', parseAnnouncement('now serving B105')).verdict).toBe('possible')
  })

  it('rejects substring matches (A105 vs A1050)', () => {
    const result = matchQueue('A105', parseAnnouncement('now serving A1050'))
    expect(result.verdict).toBe('none')
  })

  it('rejects different numbers (queue 15 vs 115)', () => {
    expect(matchQueue('15', parseAnnouncement('queue one fifteen')).verdict).toBe('none')
  })

  it('does not treat counter numbers as queue matches', () => {
    // User 105; announcement only mentions "counter 105" — no queue number.
    const parsed = parseAnnouncement('please proceed to counter one zero five')
    const result = matchQueue('105', parsed)
    // The compact parser may pick it up as a candidate; counter context
    // means the verdict must never be 'confirmed' from a counter phrase.
    if (parsed.queueIds.includes('105')) {
      expect(result.verdict).not.toBe('confirmed')
    } else {
      expect(result.verdict).toBe('none')
    }
  })

  it('returns possible for numeric-only match when user has a prefix', () => {
    const result = matchQueue('A105', parseAnnouncement('calling one zero five'))
    expect(result.verdict).toBe('possible')
  })

  it('returns none for empty announcements', () => {
    expect(matchQueue('A105', { queueIds: [], counters: [] }).verdict).toBe('none')
  })
})

describe('letter + single number combos (regression: A1, B23, a satu)', () => {
  it('parses compact attached forms anywhere in the sentence', () => {
    expect(parseAnnouncement('A1').queueIds).toEqual(['A1'])
    expect(parseAnnouncement('now serving A1').queueIds).toEqual(['A1'])
    expect(parseAnnouncement('serving B23').queueIds).toEqual(['B23'])
    expect(parseAnnouncement('A105').queueIds).toEqual(['A105'])
  })

  it('parses capital letter + spoken single digit', () => {
    expect(parseAnnouncement('A satu').queueIds).toEqual(['A1'])
    expect(parseAnnouncement('now serving A one').queueIds).toEqual(['A1'])
    expect(parseAnnouncement('B dua').queueIds).toEqual(['B2'])
  })

  it('parses spoken letter + digit after calling verbs', () => {
    expect(parseAnnouncement('calling a one').queueIds).toEqual(['A1'])
    expect(parseAnnouncement('nombor a satu').queueIds).toEqual(['A1'])
  })

  it('matches user A1 against announced A1 as confirmed', () => {
    expect(matchQueue('A1', parseAnnouncement('now serving A1')).verdict).toBe('confirmed')
    expect(matchQueue('A1', parseAnnouncement('calling a one')).verdict).toBe('confirmed')
    expect(matchQueue('A1', parseAnnouncement('A satu')).verdict).toBe('confirmed')
  })

  it('rejects letter mismatches for single-digit ids', () => {
    expect(matchQueue('A1', parseAnnouncement('serving B1')).verdict).toBe('possible')
    expect(matchQueue('A1', parseAnnouncement('serving A2')).verdict).toBe('none')
  })

  it('lowercase separated "a 1" without queue context stays an article', () => {
    // "wait a 1 minute" — not a queue call.
    expect(parseAnnouncement('please wait a 1 minute').queueIds).toEqual([])
  })
})
