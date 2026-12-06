import { useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { SettingsProvider } from '@/contexts/SettingsProvider'
import { I18nProvider } from '@/contexts/I18nProvider'
import AppLayout from '@/layouts/AppLayout'
import { Onboarding, isOnboardingComplete } from '@/components/shared/Onboarding'
import { NotificationHost } from '@/components/shared/NotificationHost'
import Dashboard from '@/pages/Dashboard'
import Tools from '@/pages/Tools'
import Activity from '@/pages/Activity'
import Settings from '@/pages/Settings'
import Assistant from '@/pages/Assistant'
import HearHome from '@/pages/HearHome'
import TalkTogether from '@/pages/TalkTogether'
import SignBridge from '@/pages/SignBridge'
import SpeakForMe from '@/pages/SpeakForMe'
import VoiceBridge from '@/pages/VoiceBridge'
import ClearVisit from '@/pages/ClearVisit'
import QueueSense from '@/pages/QueueSense'

export default function App() {
  const [showOnboarding, setShowOnboarding] = useState(!isOnboardingComplete())
  return (
    <>
      {showOnboarding && <Onboarding onDone={() => setShowOnboarding(false)} />}

    <SettingsProvider>
      <I18nProvider>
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
        <NotificationHost />
      </I18nProvider>
    </SettingsProvider>
    </>
  )
}
