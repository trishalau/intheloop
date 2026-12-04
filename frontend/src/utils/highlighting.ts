/**
 * Deterministic conversation highlighting (Phase 3).
 * Lightweight, no AI calls: keyword/name matching, question detection,
 * date/time/phone extraction. Results are marked as "possible" matches —
 * they assist attention, never claim certainty.
 */

export interface Highlight {
  start: number
  end: number
  kind: 'keyword' | 'question' | 'date' | 'time' | 'phone'
  /** The matched text. */
  text: string
}

const QUESTION_STARTERS =
  /^(what|who|when|where|why|how|which|can|could|would|will|do|does|did|is|are|was|were|have|has|should|shall|may|might|apa|siapa|bila|berapa|mengapa|bagaimana|boleh|adakah|什么|谁|几|哪|为什么|怎么|你要|你|吗|呢)/i

const TIME_RE = /\b(\d{1,2}[:.]\d{2}\s*(am|pm)?|\d{1,2}\s*(am|pm)|(\d{1,2}\s*[:.]?\s*\d{2})\b)/gi
const PHONE_RE = /(\+?6?01\d[-\s]?\d{3,4}[-\s]?\d{4})\b|\b(\d{3}[-\s]\d{4}[-\s]\d{4})\b/g
const DATE_KEYWORDS =
  /\b(today|tomorrow|tonight|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|next week|this week|month|january|february|march|april|may|june|july|august|september|october|november|december|esok|hari ini|semalam|minggu depan|isnin|selasa|rabu|khamis|jumaat|sabtu|ahad|明天|今天|昨天|下周|这周|星期|礼拜)\b/gi
const DIGIT_DATE_RE = /\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/g

/** Does this text look like a question (punctuation or starter words)? */
export function isQuestion(text: string): boolean {
  const trimmed = text.trim()
  if (/[?？]$/.test(trimmed)) return true
  if (QUESTION_STARTERS.test(trimmed)) return true
  // Mandarin question particles
  if (/[吗呢?？]/.test(trimmed)) return true
  return false
}

/**
 * Find keyword (name/word) matches with word boundaries, case-insensitive.
 * Supports CJK characters (no word-boundary spaces) as substring matches.
 */
export function findKeywordMatches(text: string, keywords: string[]): Highlight[] {
  const results: Highlight[] = []
  for (const keyword of keywords) {
    const kw = keyword.trim()
    if (!kw) continue
    const isCjk = /[\u4e00-\u9fff]/.test(kw)
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = isCjk ? new RegExp(escaped, 'gi') : new RegExp(`\\b${escaped}\\b`, 'gi')
    let match: RegExpExecArray | null
    while ((match = pattern.exec(text)) !== null) {
      results.push({ start: match.index, end: match.index + match[0].length, kind: 'keyword', text: match[0] })
      if (match.index === pattern.lastIndex) pattern.lastIndex++ // zero-length guard
    }
  }
  return results
}

/** Extract dates, times and phone numbers from text. */
export function findImportantInfo(text: string): Highlight[] {
  const results: Highlight[] = []
  const push = (match: RegExpExecArray, kind: Highlight['kind']) => {
    if (match[0].trim().length >= 2) {
      results.push({ start: match.index, end: match.index + match[0].length, kind, text: match[0] })
    }
  }
  let m: RegExpExecArray | null
  TIME_RE.lastIndex = 0
  while ((m = TIME_RE.exec(text)) !== null) push(m, 'time')
  DATE_KEYWORDS.lastIndex = 0
  while ((m = DATE_KEYWORDS.exec(text)) !== null) push(m, 'date')
  DIGIT_DATE_RE.lastIndex = 0
  while ((m = DIGIT_DATE_RE.exec(text)) !== null) push(m, 'date')
  PHONE_RE.lastIndex = 0
  while ((m = PHONE_RE.exec(text)) !== null) push(m, 'phone')
  return results
}

/** Merge all highlights, resolving overlaps (earlier/longer wins). */
export function findHighlights(text: string, keywords: string[], detectQuestions: boolean): Highlight[] {
  const all = [...findKeywordMatches(text, keywords), ...findImportantInfo(text)]
  if (detectQuestions && isQuestion(text)) {
    // Mark the whole segment as a possible question by highlighting the last
    // sentence's span is complex; we flag it via a question marker on the
    // segment level instead — return text-level highlights only here.
  }
  // Sort by start, then by length descending; drop overlapping.
  all.sort((a, b) => a.start - b.start || b.end - a.end - (a.end - a.start))
  const merged: Highlight[] = []
  for (const h of all) {
    const last = merged[merged.length - 1]
    if (last && h.start < last.end) continue
    merged.push(h)
  }
  return merged
}

/** Render a segment's text into highlight spans for the UI. */
export function renderHighlighted(text: string, highlights: Highlight[]): Array<{ text: string; kind?: Highlight['kind'] }> {
  if (!highlights.length) return [{ text }]
  const parts: Array<{ text: string; kind?: Highlight['kind'] }> = []
  let cursor = 0
  for (const h of highlights) {
    if (h.start > cursor) parts.push({ text: text.slice(cursor, h.start) })
    parts.push({ text: text.slice(h.start, h.end), kind: h.kind })
    cursor = h.end
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) })
  return parts
}
