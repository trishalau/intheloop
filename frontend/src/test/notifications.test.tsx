import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import notificationService from '@/services/notificationService'
import { NotificationHost } from '@/components/shared/NotificationHost'
import { SettingsProvider } from '@/contexts/SettingsProvider'
import { I18nProvider } from '@/contexts/I18nProvider'
import { DEFAULT_SETTINGS } from '@/types'

function renderHost() {
  return render(
    <MemoryRouter>
      <SettingsProvider>
        <I18nProvider>
          <NotificationHost />
        </I18nProvider>
      </SettingsProvider>
    </MemoryRouter>,
  )
}

function notifyNow(input: Parameters<typeof notificationService.notify>[0]) {
  act(() => {
    notificationService.notify(input)
  })
}

function setSettings(prefs: Record<string, unknown>) {
  localStorage.setItem('intheloop:settings', JSON.stringify({ ...DEFAULT_SETTINGS, ...prefs }))
}

describe('notification presentation', () => {
  beforeEach(() => {
    localStorage.clear()
    notificationService.dismiss()
    notificationService.clearHistory()
  })

  it('renders a banner notification by default', () => {
    renderHost()
    notifyNow({ title: 'phone', body: 'A phone may be ringing.', moduleId: 'hear-home' })
    expect(screen.getByRole('alert')).toHaveTextContent('phone')
  })

  it('renders full-screen when the notification requests it (HearHome priority category)', () => {
    renderHost()
    notifyNow({
      title: 'doorbell',
      body: 'Someone may be at the door.',
      moduleId: 'hear-home',
      tone: 'alert',
      fullscreen: true,
    })
    const alert = screen.getByRole('alert')
    // Full-screen host covers the viewport and shows a large title.
    expect(alert.className).toContain('inset-0')
    expect(alert).toHaveTextContent('doorbell')
  })

  it('banner notifications auto-dismiss after 8 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const view = renderHost()
      notifyNow({ title: 'music', moduleId: 'hear-home' })
      expect(screen.getByRole('alert')).toBeTruthy()
      vi.advanceTimersByTime(8500)
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
      view.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('full-screen notifications do not auto-dismiss', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const view = renderHost()
      notifyNow({ title: 'alarm', moduleId: 'hear-home', fullscreen: true })
      vi.advanceTimersByTime(20_000)
      expect(screen.getByRole('alert')).toBeTruthy()
      view.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('full-screen can also come from the global setting', () => {
    setSettings({ notificationStyle: 'fullscreen' })
    renderHost()
    notifyNow({ title: 'phone', moduleId: 'hear-home' })
    const alert = screen.getByRole('alert')
    expect(alert.className).toContain('inset-0')
  })
})
