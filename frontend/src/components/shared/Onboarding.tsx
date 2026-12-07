import { useState } from 'react'
import { Bell, CalendarCheck, Hand, ListChecks, MessageCircle, Phone, SkipForward, Users } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import storageService from '@/services/storageService'
import { Button } from '@/components/ui/Button'

const KEY = 'onboarding-complete'

export function isOnboardingComplete(): boolean {
  return storageService.get<boolean>(KEY, false)
}

/** Lightweight first-run intro. Skippable; never requests mic/camera. */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const [step, setStep] = useState(0)
  const steps = [
    { icon: Bell, title: t('onboarding.steps.hearhome.title'), text: t('onboarding.steps.hearhome.text') },
    { icon: Users, title: t('onboarding.steps.talktogether.title'), text: t('onboarding.steps.talktogether.text') },
    { icon: Hand, title: t('onboarding.steps.signbridge.title'), text: t('onboarding.steps.signbridge.text') },
    { icon: MessageCircle, title: t('onboarding.steps.speakforme.title'), text: t('onboarding.steps.speakforme.text') },
    { icon: Phone, title: t('onboarding.steps.voicebridge.title'), text: t('onboarding.steps.voicebridge.text') },
    { icon: CalendarCheck, title: t('onboarding.steps.clearvisit.title'), text: t('onboarding.steps.clearvisit.text') },
    { icon: ListChecks, title: t('onboarding.steps.queuesense.title'), text: t('onboarding.steps.queuesense.text') },
  ]
  const isLast = step === steps.length - 1
  const Icon = steps[step].icon

  const finish = () => {
    storageService.set(KEY, true)
    onDone()
  }

  return (
    <div className="fixed inset-0 z-50 bg-white/97 backdrop-blur flex flex-col items-center justify-center p-6" role="dialog" aria-label={t('onboarding.title')}>
      <div className="max-w-md w-full text-center">
        <span aria-hidden="true" className="mx-auto grid place-items-center w-16 h-16 rounded-2xl bg-lavender-soft mb-4">
          <Icon size={32} className="text-purple-deep" aria-hidden="true" />
        </span>
        <p className="text-sm font-bold text-purple-deep uppercase tracking-wide mb-1">
          {step + 1} / {steps.length}
        </p>
        <h2 className="text-2xl font-extrabold text-ink">{steps[step].title}</h2>
        <p className="mt-3 text-ink-soft leading-relaxed">{steps[step].text}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {isLast ? (
            <Button size="lg" onClick={finish}>
              {t('onboarding.getStarted')}
            </Button>
          ) : (
            <Button size="lg" onClick={() => setStep(step + 1)}>
              {t('onboarding.next')}
            </Button>
          )}
          {!isLast && (
            <Button variant="ghost" onClick={finish}>
              <SkipForward size={18} aria-hidden="true" />
              {t('onboarding.skip')}
            </Button>
          )}
        </div>
        {isLast && (
          <p className="mt-6 text-sm text-ink-soft">{t('onboarding.doneHint')}</p>
        )}
      </div>
    </div>
  )
}
