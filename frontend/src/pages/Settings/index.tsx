import { useEffect, useState } from 'react'
import { Contrast, Gauge, Languages, RotateCcw, Vibrate, Volume2, BellRing } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { INTERFACE_LANGUAGES, SPEECH_LANGUAGES, SPEECH_RECOGNITION_LANGUAGES } from '@/config/app'
import textToSpeechService from '@/services/textToSpeechService'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Field } from '@/components/ui/Input'
import { Alert } from '@/components/ui/Feedback'
import { PrivacyInfo } from '@/components/shared/PrivacyInfo'
import { cn } from '@/utils/helpers'
import type { TextSize } from '@/types'

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  icon,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (value: boolean) => void
  icon?: React.ReactNode
}) {
  const { t } = useI18n()
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="flex items-start gap-3 min-w-0">
        {icon}
        <div className="min-w-0">
          <p className="font-semibold text-ink">{label}</p>
          {hint && <p className="mt-0.5 text-sm text-ink-soft">{hint}</p>}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative shrink-0 w-14 h-8 rounded-full transition-colors tap-target',
          checked ? 'bg-purple-deep' : 'bg-ink-soft/30',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all',
            checked ? 'left-7' : 'left-1',
          )}
        />
        <span className="sr-only">{checked ? t('common.enabled') : t('common.disabled')}</span>
      </button>
    </div>
  )
}

export default function Settings() {
  const { t } = useI18n()
  const { settings, update, reset } = useSettings()
  const [voices, setVoices] = useState(() => textToSpeechService.getVoicesForLanguage(settings.ttsLanguage))
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetNotice, setResetNotice] = useState(false)

  useEffect(() => setVoices(textToSpeechService.getVoicesForLanguage(settings.ttsLanguage)), [settings.ttsLanguage])

  useEffect(() => {
    const unsub = textToSpeechService.onVoicesChanged(() => setVoices(textToSpeechService.getVoicesForLanguage(settings.ttsLanguage)))
    return () => {
      unsub()
    }
  }, [settings.ttsLanguage])

  const handleReset = () => {
    reset()
    setConfirmReset(false)
    setResetNotice(true)
    setTimeout(() => setResetNotice(false), 4000)
  }

  const textSizeOptions: { value: TextSize; label: string }[] = [
    { value: 'standard', label: t('settings.textSizeOptions.standard') },
    { value: 'large', label: t('settings.textSizeOptions.large') },
    { value: 'xlarge', label: t('settings.textSizeOptions.xlarge') },
  ]

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-extrabold text-ink">{t('settings.title')}</h2>
        <p className="mt-1 text-ink-soft">{t('settings.subtitle')}</p>
      </div>

      {resetNotice && <Alert tone="success">{t('settings.resetDone')}</Alert>}

      <p className="text-sm text-ink-soft">{t('settings.appliedNotice')}</p>

      {/* Language */}
      <Card>
        <CardHeader title={t('settings.language')} icon={<Languages size={20} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          <Select
            id="settings-language"
            label={t('settings.language')}
            value={settings.language}
            onChange={(e) => update({ language: e.target.value as (typeof INTERFACE_LANGUAGES)[number]['code'] })}
          >
            {INTERFACE_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </Select>
        </CardContent>
      </Card>

      {/* Appearance */}
      <Card>
        <CardHeader title={t('settings.appearance')} icon={<Contrast size={20} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink">{t('settings.textSize')}</legend>
            <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label={t('settings.textSize')}>
              {textSizeOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={settings.textSize === opt.value}
                  onClick={() => update({ textSize: opt.value })}
                  className={cn(
                    'rounded-xl px-5 py-3 font-semibold tap-target transition-colors border-2',
                    settings.textSize === opt.value
                      ? 'bg-lavender-soft border-purple-deep text-ink'
                      : 'bg-surface border-transparent text-ink-soft hover:text-ink',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="divide-y divide-ink/5 mt-2">
            <ToggleRow
              label={t('settings.highContrast')}
              checked={settings.highContrast}
              onChange={(v) => update({ highContrast: v })}
              icon={<Contrast size={20} aria-hidden="true" className="text-purple-deep mt-0.5" />}
            />
            <ToggleRow
              label={t('settings.reducedMotion')}
              checked={settings.reducedMotion}
              onChange={(v) => update({ reducedMotion: v })}
              icon={<Gauge size={20} aria-hidden="true" className="text-purple-deep mt-0.5" />}
            />
          </div>
        </CardContent>
      </Card>

      {/* Speech */}
      <Card>
        <CardHeader title={t('settings.speech')} icon={<Volume2 size={20} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              id="settings-speech-language"
              label={t('settings.speechLanguage')}
              value={settings.speechLanguage}
              onChange={(e) => update({ speechLanguage: e.target.value })}
            >
              {SPEECH_RECOGNITION_LANGUAGES.map((lang) => (
                <option key={lang.bcp47} value={lang.bcp47}>
                  {lang.label}
                </option>
              ))}
            </Select>
            <Select
              id="settings-tts-language"
              label={t('settings.ttsLanguage')}
              value={settings.ttsLanguage}
              onChange={(e) => update({ ttsLanguage: e.target.value, ttsVoiceURI: null })}
            >
              {SPEECH_LANGUAGES.map((lang) => (
                <option key={lang.bcp47} value={lang.bcp47}>
                  {lang.label}
                </option>
              ))}
            </Select>
            <Select
              id="settings-voice"
              label={t('settings.ttsVoice')}
              value={settings.ttsVoiceURI ?? ''}
              onChange={(e) => update({ ttsVoiceURI: e.target.value || null })}
            >
              <option value="">{t('settings.ttsVoiceNone')}</option>
              {voices.map((v) => (
                <option key={v.uri} value={v.uri}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </Select>
            <Field label={t('settings.rate')} htmlFor="settings-rate">
              <input
                id="settings-rate"
                type="range"
                min={0.5}
                max={1.5}
                step={0.25}
                value={settings.ttsRate}
                onChange={(e) => update({ ttsRate: Number(e.target.value) })}
                className="w-full accent-[#7250A8] tap-target"
                aria-valuetext={`${settings.ttsRate}x`}
              />
            </Field>
          </div>
        </CardContent>
      </Card>

      {/* Notifications */}
      <Card>
        <CardHeader title={t('settings.notifications')} icon={<BellRing size={20} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink">{t('settings.notificationStyle')}</legend>
            <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label={t('settings.notificationStyle')}>
              {(['banner', 'fullscreen'] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  role="radio"
                  aria-checked={settings.notificationStyle === style}
                  onClick={() => update({ notificationStyle: style })}
                  className={cn(
                    'rounded-xl px-5 py-3 font-semibold tap-target transition-colors border-2',
                    settings.notificationStyle === style
                      ? 'bg-yellow-soft border-purple-deep text-ink'
                      : 'bg-surface border-transparent text-ink-soft hover:text-ink',
                  )}
                >
                  {t(`settings.notificationStyleOptions.${style}`)}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="divide-y divide-ink/5 mt-2">
            <ToggleRow
              label={t('settings.vibration')}
              hint={t('settings.vibrationHint')}
              checked={settings.vibrationEnabled}
              onChange={(v) => update({ vibrationEnabled: v })}
              icon={<Vibrate size={20} aria-hidden="true" className="text-purple-deep mt-0.5" />}
            />
          </div>
        </CardContent>
      </Card>

      {/* Guest info + reset */}
      <Card>
        <CardHeader title={t('settings.guest')} />
        <CardContent>
          <p className="text-ink-soft">{t('settings.guestHint')}</p>
          <div className="mt-4">
            <Button variant="secondary" onClick={() => setConfirmReset(true)}>
              <RotateCcw size={18} aria-hidden="true" />
              {t('settings.reset')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <PrivacyInfo />

      {confirmReset && (
        <div role="dialog" aria-modal="true" aria-labelledby="reset-confirm-title" className="fixed inset-0 z-50 grid place-items-center p-4">
          <button type="button" aria-label={t('common.close')} className="absolute inset-0 bg-ink/30 backdrop-blur-sm" onClick={() => setConfirmReset(false)} />
          <div className="relative card-surface bg-white p-6 max-w-md w-full">
            <h3 id="reset-confirm-title" className="text-lg font-bold text-ink">
              {t('settings.resetConfirm')}
            </h3>
            <div className="mt-5 flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirmReset(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" onClick={handleReset}>
                {t('settings.resetOk')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
