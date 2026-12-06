import { lazy, Suspense, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { SettingsProvider } from '@/contexts/SettingsProvider'
import { I18nProvider } from '@/contexts/I18nProvider'
import { useI18n } from '@/contexts/I18nContext'
import AppLayout from '@/layouts/AppLayout'
import { Onboarding, isOnboardingComplete } from '@/components/shared/Onboarding'
import { NotificationHost } from '@/components/shared/NotificationHost'

const Dashboard = lazy(() => import('@/pages/Dashboard'))
const Tools = lazy(() => import('@/pages/Tools'))
const Activity = lazy(() => import('@/pages/Activity'))
const Settings = lazy(() => import('@/pages/Settings'))
const Assistant = lazy(() => import('@/pages/Assistant'))
const HearHome = lazy(() => import('@/pages/HearHome'))
const TalkTogether = lazy(() => import('@/pages/TalkTogether'))
const SignBridge = lazy(() => import('@/pages/SignBridge'))
const SpeakForMe = lazy(() => import('@/pages/SpeakForMe'))
const VoiceBridge = lazy(() => import('@/pages/VoiceBridge'))
const ClearVisit = lazy(() => import('@/pages/ClearVisit'))
const QueueSense = lazy(() => import('@/pages/QueueSense'))

function RouteLoading() {
  const { t } = useI18n()
  return <div className="p-6 text-center text-ink-soft" role="status" aria-live="polite">{t('common.loading')}</div>
}

export default function App() {
  const [showOnboarding, setShowOnboarding] = useState(!isOnboardingComplete())
  return (
    <SettingsProvider>
      <I18nProvider>
        {showOnboarding && <Onboarding onDone={() => setShowOnboarding(false)} />}
        <Suspense fallback={<RouteLoading />}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="tools" element={<Tools />} />
              <Route path="activity" element={<Activity />} />
              <Route path="settings" element={<Settings />} />
              <Route path="assistant" element={<Assistant />} />
              <Route path="hear-home" element={<HearHome />} />
              <Route path="talk-together" element={<TalkTogether />} />
              <Route path="sign-bridge" element={<SignBridge />} />
              <Route path="speak-for-me" element={<SpeakForMe />} />
              <Route path="voice-bridge" element={<VoiceBridge />} />
              <Route path="clear-visit" element={<ClearVisit />} />
              <Route path="queue-sense" element={<QueueSense />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
        <NotificationHost />
      </I18nProvider>
    </SettingsProvider>
  )
}
