import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import App from '@/App'
import { SettingsProvider } from '@/contexts/SettingsProvider'
import { I18nProvider } from '@/contexts/I18nProvider'

function renderApp(route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <SettingsProvider>
        <I18nProvider>
          <App />
        </I18nProvider>
      </SettingsProvider>
    </MemoryRouter>,
  )
}

const MODULE_ROUTES = [
  ['/hear-home', 'HearHome'],
  ['/talk-together', 'TalkTogether'],
  ['/sign-bridge', 'SignBridge'],
  ['/speak-for-me', 'SpeakForMe'],
  ['/voice-bridge', 'VoiceBridge'],
  ['/clear-visit', 'ClearVisit'],
  ['/queue-sense', 'QueueSense'],
] as const

describe('navigation across all pages', () => {
  it('renders the dashboard hero at the root route', () => {
    renderApp('/')
    expect(screen.getByRole('heading', { level: 2, name: /Everyone deserves to be in the loop/i })).toBeInTheDocument()
  })

  it.each(MODULE_ROUTES)('renders module page at %s', (route, name) => {
    // Module name appears in the sidebar nav AND the page heading —
    // assert the main page heading (h2) is present.
    const unmount = renderApp(route).unmount
    const headings = screen.getAllByRole('heading', { level: 2, name: new RegExp(`^${name}$`) })
    expect(headings.length).toBeGreaterThanOrEqual(1)
    unmount()
  })

  it('renders Tools, Activity and Settings pages', () => {
    let view = renderApp('/tools')
    expect(screen.getAllByRole('heading', { name: /^Tools$/ }).length).toBeGreaterThanOrEqual(1)
    view.unmount()

    view = renderApp('/activity')
    expect(screen.getAllByRole('heading', { name: /^Activity$/ }).length).toBeGreaterThanOrEqual(1)
    view.unmount()

    view = renderApp('/settings')
    expect(screen.getAllByRole('heading', { name: /^Settings$/ }).length).toBeGreaterThanOrEqual(1)
    view.unmount()
  })

  it('shows an empty state on the dashboard activity section when no records exist', () => {
    localStorage.clear()
    renderApp('/')
    expect(screen.getByText(/Your recent activity will appear here/i)).toBeInTheDocument()
  })
})

describe('accessibility settings persistence', () => {
  it('applies and persists preferences to localStorage and <html> attributes', async () => {
    localStorage.clear()
    const view = renderApp('/settings')

    // Enable high contrast via the switch.
    const contrastSwitch = screen.getByRole('switch', { name: /High contrast mode/i })
    contrastSwitch.click()

    await waitFor(() => {
      expect(document.documentElement.dataset.contrast).toBe('high')
      const stored = JSON.parse(localStorage.getItem('intheloop:settings') ?? '{}')
      expect(stored.highContrast).toBe(true)
    })
    view.unmount()
  })
})

describe('language selection', () => {
  it('switches the interface language to Bahasa Melayu', async () => {
    localStorage.clear()
    const view = renderApp('/')

    const languageSelect = screen.getByLabelText(/Language/i, { selector: 'select' })
    expect(languageSelect).toBeInTheDocument()
    // Header select on desktop (hidden on mobile via CSS but still in DOM).
    languageSelect instanceof HTMLSelectElement && (languageSelect.value = 'ms')
    languageSelect.dispatchEvent(new Event('change', { bubbles: true }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: /Semua berhak berada dalam maklumat/i })).toBeInTheDocument()
    })
    view.unmount()
  })
})
