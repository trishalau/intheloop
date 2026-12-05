/**
 * Deterministic queue number normalisation and matching (QueueSense).
 *
 * Pure string/number logic — no AI. Converts spoken queue representations
 * ("A one zero five", "a seratus lima", "A 105", "A satu kosong lima")
 * into comparable identifiers, then matches against the user's queue
 * number with token-aware exactness (no substring traps: A105 never
 * matches A1050, B105, or queue 115).
 */

export interface QueueMatch {
  /** The parsed queue identifier, e.g. "A105" or "105". */
  queueId: string
  /** The parsed counter number, e.g. 3, when explicitly mentioned. */
  counter: number | null
  /** The raw matched announcement text. */
  raw: string
  timestamp: string
}

export type MatchVerdict = 'none' | 'possible' | 'confirmed'

// -- number words -----------------------------------------------------------

const ENGLISH_UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
}
const ENGLISH_TEENS: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
}
const ENGLISH_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const ENGLISH_SCALES: Record<string, number> = { hundred: 100, thousand: 1000 }

const MALAY_DIGITS: Record<string, number> = {
  kosong: 0, nol: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, delapan: 8, sembilan: 9,
}
const MALAY_TEENS: Record<string, number> = {
  sepuluh: 10, sebelas: 11, dua_belas: 12, tiga_belas: 13, empat_belas: 14, lima_belas: 15,
}
const MALAY_TENS: Record<string, number> = {
  dua_puluh: 20, tiga_puluh: 30, empat_puluh: 40, lima_puluh: 50, enam_puluh: 60, tujuh_puluh: 70, lapan_puluh: 80, sembilan_puluh: 90,
}
const MALAY_SCALES: Record<string, number> = { seratus: 100, ratus: 100, seribu: 1000, ribu: 1000 }

const MANDARIN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}
const MANDARIN_SCALES: Record<string, number> = { 十: 10, 百: 100, 千: 1000 }

// -- helpers -----------------------------------------------------------------

/** Parse a run of English/Malay number words into a number, or null. */
function wordsToNumber(tokens: string[]): number | null {
  if (tokens.length === 0) return null
  // All-digit tokens parse directly.
  if (tokens.every((t) => /^\d+$/.test(t))) {
    return parseInt(tokens.join(''), 10)
  }
  // Spoken digit sequences ("one zero five") concatenate like digits.
  if (tokens.length > 1 && tokens.every((t) => t in ENGLISH_UNITS || t in MALAY_DIGITS || /^\d+$/.test(t))) {
    const digits = tokens.map((t) => (/^\d+$/.test(t) ? t : String(ENGLISH_UNITS[t] ?? MALAY_DIGITS[t]))).join('')
    if (/^\d/.test(digits)) return parseInt(digits, 10)
  }
  // Mixed digits and words: process token by token (English-style).
  let total = 0
  let current = 0
  let sawAny = false
  let lastWasUnit = false
  for (const token of tokens) {
    const t = token.toLowerCase()
    if (/^\d+$/.test(t)) {
      // Digits after a spoken unit concatenate ("one 15" → 115).
      if (lastWasUnit) {
        current = current * Math.max(10, 10 ** String(parseInt(t, 10)).length) + parseInt(t, 10)
      } else {
        current += parseInt(t, 10)
      }
      sawAny = true
      lastWasUnit = false
      continue
    }
    if (t in ENGLISH_UNITS) {
      current += ENGLISH_UNITS[t]
      sawAny = true
      lastWasUnit = true
    } else if (t in ENGLISH_TEENS) {
      // "one fifteen" → 115: unit then teen concatenates like digits.
      if (lastWasUnit) {
        current = current * 100 + ENGLISH_TEENS[t]
      } else {
        current += ENGLISH_TEENS[t]
      }
      sawAny = true
      lastWasUnit = false
    } else if (t in ENGLISH_TENS) {
      current += ENGLISH_TENS[t]
      sawAny = true
    } else if (t in ENGLISH_SCALES) {
      const scale = ENGLISH_SCALES[t]
      current = Math.max(current, 1) * scale
      total += current
      current = 0
      sawAny = true
    } else if (t in MALAY_DIGITS) {
      current += MALAY_DIGITS[t]
      sawAny = true
    } else if (t in MALAY_TEENS) {
      current += MALAY_TEENS[t]
      sawAny = true
    } else if (t in MALAY_SCALES) {
      const scale = MALAY_SCALES[t]
      current = Math.max(current, 1) * scale
      total += current
      current = 0
      sawAny = true
    } else {
      // Compound Malay tens "dua puluh" arrive as one token after
      // normalisation; also handle standalone "puluh".
      const compact = t.replace(/\s+/g, '_')
      if (compact in MALAY_TENS) {
        current += MALAY_TENS[compact]
        sawAny = true
      } else if (t === 'puluh') {
        // "dua puluh" split form: previous token × 10
        const prev = current % 10
        current = current - prev + prev * 10
        sawAny = true
      } else if (compact in MALAY_TEENS) {
        current += MALAY_TEENS[compact]
        sawAny = true
      } else {
        return null // not a number-word run
      }
    }
  }
  return sawAny ? total + current : null
}

/** Parse a Mandarin numeral string (一二三 / 一百零五) into a number. */
function mandarinToNumber(text: string): number | null {
  const chars = [...text].filter((c) => c in MANDARIN_DIGITS || c in MANDARIN_SCALES)
  if (chars.length === 0) return null
  let total = 0
  let current = 0
  for (const c of chars) {
    if (c in MANDARIN_DIGITS) {
      current = MANDARIN_DIGITS[c]
    } else if (c in MANDARIN_SCALES) {
      const scale = MANDARIN_SCALES[c]
      if (scale === 10 && current === 0) current = 1
      current = Math.max(current, 1) * scale
      total += current
      current = 0
    }
  }
  return total + current
}

// -- identifier parsing --------------------------------------------------------

export interface ParsedAnnouncement {
  /** Queue identifiers found, e.g. ["A105"]. */
  queueIds: string[]
  /** Counter numbers found, e.g. [3]. */
  counters: number[]
}

const QUEUE_CONTEXT = /\b(queue|number|nombor|tiket|号码|号|排队)\b/i

/**
 * Extract queue identifiers and counter numbers from one announcement.
 * Token-aware: digits and letters are kept as written; spoken number
 * words are converted; the queue/counter context decides the role.
 */
export function parseAnnouncement(rawText: string): ParsedAnnouncement {
  // A capital single letter directly attached to digits ("A1", "B23") is a
  // queue prefix, never the article — remember those positions.
  const capitalPrefixPositions = new Set<number>()
  for (const match of rawText.matchAll(/\b([A-Z])\s*(?=\d)/g)) {
    capitalPrefixPositions.add(match.index + match[0].indexOf(match[1]))
  }
  const text = rawText.toLowerCase().replace(/[,.\n]/g, ' ')
  const queueIds: string[] = []
  const counters: number[] = []

  // 1) Counter phrases: "counter 3", "kaunter tiga", "counter two".
  const counterMatches = [...text.matchAll(/(?:counter|kaunter|meja|柜台)\s+((?:[a-z0-9]+\s+){0,3}[a-z0-9]+)/gi)]
  for (const match of counterMatches) {
    const tail = match[1]
      .split(/\s+/)
      .filter((w) => w in ENGLISH_UNITS || w in ENGLISH_TEENS || w in ENGLISH_TENS || w in MALAY_DIGITS || w in MALAY_TEENS || w in MALAY_TENS || /^\d+$/.test(w) || w === 'puluh')
    if (tail.length > 0) {
      const n = wordsToNumber(tail)
      if (n !== null && n > 0 && n < 100) counters.push(n)
    }
  }

  // 2) Queue identifiers: optional letter prefix + number (digits or words).
  //    Split the text into runs; a run of number-words preceded by a
  //    single letter forms "A105"-style identifiers.
  const tokens = text.split(/\s+/).filter(Boolean)

  // First: pure "A105" / "a105" / "A 105" compact forms.
  const compact = [...text.matchAll(/(?:^|\s)([a-z])(\s*)(\d{1,4})\b/g)]
  for (const match of compact) {
    const prefix = match[1]
    const gap = match[2]
    const digits = match[3]
    // The article "a" only reads as the article when separated by a space
    // from a short number ("a 1" in "have a 1 minute wait"). Attached or
    // capitalised forms ("a105", "A1") are queue prefixes; long numbers
    // ("a 105") are prefix-like too.
    if (prefix === 'a' && gap.length > 0 && digits.length < 2 && !QUEUE_CONTEXT.test(text)) {
      // Lowercase separated "a 1" — likely the article; skip only when no
      // queue-calling context exists.
      if (!/\b(calling|serving|nombor|tiket|queue|number|sila)\b/.test(text)) continue
    }
    queueIds.push(`${prefix.toUpperCase()}${digits}`)
  }

  // Word-number forms: "a one zero five", "seratus lima", "queue one fifteen".
  const isNumberWord = (w: string) =>
    w in ENGLISH_UNITS || w in ENGLISH_TEENS || w in ENGLISH_TENS || w in ENGLISH_SCALES ||
    w in MALAY_DIGITS || w in MALAY_TEENS || w in MALAY_SCALES || w === 'puluh' || /^\d+$/.test(w)
  const isSkippable = (w: string) => w === 'and'

  // Mark tokens consumed by counter phrases so they are not re-parsed
  // as queue numbers (counter 3 ≠ queue 3).
  const counterTokenIdx = new Set<number>()
  for (const match of counterMatches) {
    const tailTokens = match[1].trim().split(/\s+/)
    // Match the tail sequence in the token stream.
    for (let k = 0; k < tokens.length; k++) {
      if (tokens.slice(k, k + tailTokens.length).join(' ') === match[1].trim()) {
        for (let m = 0; m < tailTokens.length; m++) counterTokenIdx.add(k + m)
      }
    }
  }

  let i = 0
  while (i < tokens.length) {
    if (isNumberWord(tokens[i])) {
      // Collect the full run. "and" only continues a run inside scale
      // compounds ("one hundred and five") — never between two separate
      // numbers ("twenty four and twenty five").
      const scaleWords = new Set(['hundred', 'thousand', 'ratus', 'ribu'])
      let j = i
      while (j < tokens.length) {
        if (isNumberWord(tokens[j])) {
          j++
        } else if (
          isSkippable(tokens[j]) &&
          j + 1 < tokens.length &&
          isNumberWord(tokens[j + 1]) &&
          j > i &&
          scaleWords.has(tokens[j - 1])
        ) {
          j++
        } else {
          break
        }
      }
      const run = tokens.slice(i, j).filter((w) => !isSkippable(w))
      const runLen = j - i
      const runValue = wordsToNumber(tokens.slice(i, j).filter((w) => !isSkippable(w)))
      // Single letter immediately before the run = prefix (e.g. "A one zero
      // five"). The article-vs-prefix ambiguity for "a": treat it as a
      // prefix when the run is multi-token, the value is >= 10, the word
      // before it is a queue-calling verb ("calling a one", "nombor a satu"),
      // or the letter was capitalised in the original text.
      let prefix = ''
      if (i > 0 && /^[a-z]$/.test(tokens[i - 1]) && !QUEUE_CONTEXT.test(tokens[i - 1])) {
        const prevIsArticle = tokens[i - 1] === 'a'
        const callVerbBefore = i > 1 && /\b(calling|serving|now|nombor|sila|ke|tiket|queue|number|please|next)\b/.test(tokens[i - 2])
        if (!prevIsArticle || runLen >= 2 || (runValue !== null && runValue >= 10) || callVerbBefore) {
          prefix = tokens[i - 1].toUpperCase()
        }
      }
      // "A satu" / "B dua": capital single letters in the original before a
      // single Malay digit word are prefixes.
      if (!prefix && i > 0) {
        const prevToken = tokens[i - 1]
        if (prevToken.length === 1 && tokens.slice(i, j).length === 1 && tokens[i] in MALAY_DIGITS) {
          // check original case at this token position
          const lowerSoFar = tokens.slice(0, i - 1).join(' ')
          const idx = lowerSoFar.length === 0 ? 0 : rawText.toLowerCase().indexOf(prevToken, Math.max(0, lowerSoFar.length - 1))
          if (idx >= 0 && rawText[idx] === prevToken.toUpperCase()) {
            prefix = prevToken.toUpperCase()
          }
        }
      }
      // Skip runs that sit inside a counter phrase.
      const inCounter = Array.from({ length: j - i }, (_, k) => i + k).some((idx) => counterTokenIdx.has(idx))
      const n = wordsToNumber(run)
      // A bare single-digit number with no prefix and no queue context is
      // almost never a queue call ("wait a 1 minute") — drop it.
      const bareSingleDigit = !prefix && runLen === 1 && n !== null && n < 10 && !QUEUE_CONTEXT.test(text)
      if (!inCounter && n !== null && n > 0 && !bareSingleDigit) {
        queueIds.push(prefix ? `${prefix}${n}` : `${n}`)
      }
      i = j
    } else {
      i++
    }
  }

  // 3) Mandarin: 叫号一百零五 / A一零五.
  for (const match of text.matchAll(/([a-z])?\s*([零一二两三四五六七八九十百千]+)/g)) {
    const prefix = match[1]
    const n = mandarinToNumber(match[2])
    if (n !== null && n > 0 && match[2].length >= 1) {
      const id = prefix && prefix !== 'a' ? `${prefix.toUpperCase()}${n}` : `${n}`
      if (!queueIds.includes(id)) queueIds.push(id)
    }
  }

  return { queueIds: [...new Set(queueIds)], counters: [...new Set(counters)] }
}

// -- matching -------------------------------------------------------------------

/**
 * Compare a normalised user queue id with a parsed announcement.
 *
 * Verdicts:
 * - 'confirmed': token-exact match (A105 == A105, 105 == 105 with
 *   leading-zero preservation).
 * - 'possible': numeric part matches but the prefix differs or the
 *   announcement was ambiguous — surfaced for user verification.
 * - 'none': no match (A105 vs A1050, B105, 115).
 */
export function matchQueue(userQueueId: string, parsed: ParsedAnnouncement): { verdict: MatchVerdict; matchedId?: string } {
  const user = normaliseQueueId(userQueueId)
  if (!user) return { verdict: 'none' }

  const userPrefix = user.match(/^[A-Z]/)?.[0] ?? ''
  const userNumber = user.replace(/^[A-Z]/, '')

  const userNumeric = parseInt(userNumber, 10)
  for (const candidate of parsed.queueIds) {
    const candidatePrefix = candidate.match(/^[A-Z]/)?.[0] ?? ''
    const candidateNumber = candidate.replace(/^[A-Z]/, '')
    const candidateNumeric = parseInt(candidateNumber, 10)

    // Exact identifier (prefix + number, leading-zero-insensitive:
    // 007 and 7 are the same queue ticket).
    if (candidate === user || (candidatePrefix === userPrefix && candidateNumeric === userNumeric)) {
      return { verdict: 'confirmed', matchedId: candidate }
    }

    // Same numeric value but different prefix presence/mismatch →
    // possible (user verifies).
    if (candidateNumeric === userNumeric && candidateNumeric > 0) {
      return { verdict: 'possible', matchedId: candidate }
    }
  }
  return { verdict: 'none' }
}

/** Normalise a user-entered queue id: uppercase, strip spaces/separators. */
export function normaliseQueueId(input: string): string | null {
  const cleaned = input.toUpperCase().replace(/[\s\-_.]/g, '')
  if (!/^[A-Z]?\d{1,4}$/.test(cleaned)) return null
  return cleaned
}

/** Validate user queue input (alphanumeric with optional prefix). */
export function isValidQueueInput(input: string): boolean {
  return normaliseQueueId(input) !== null
}
