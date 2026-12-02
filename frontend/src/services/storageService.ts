/**
 * Local storage service — non-sensitive preferences and activity history.
 * All writes are guarded so private-mode browsers fail silently.
 */

const PREFIX = 'intheloop:'

export default {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(PREFIX + key)
      if (raw === null) return fallback
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  },

  set(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value))
      return true
    } catch {
      return false
    }
  },

  remove(key: string) {
    try {
      localStorage.removeItem(PREFIX + key)
    } catch {
      /* storage unavailable */
    }
  },
}
