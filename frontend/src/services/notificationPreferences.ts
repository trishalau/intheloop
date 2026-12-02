/** Small helper for notification-style preferences (kept separate for testability). */

export default {
  isVibrationSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
  },
  isFullscreenAlertSupported(): boolean {
    return typeof document !== 'undefined' && !!document.documentElement.requestFullscreen
  },
}
