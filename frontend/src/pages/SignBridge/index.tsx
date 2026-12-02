import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Hand,
  Pause,
  Play,
  Share2,
  Square,
  Trash2,
  Undo2,
  Video,
  Volume2,
} from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useCamera } from '@/hooks/useCamera'
import signRecognitionService, { type AslRecognitionResult } from '@/services/signRecognitionService'
import textToSpeechService from '@/services/textToSpeechService'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PhaseNotice, EmptyState, Alert } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { TextArea } from '@/components/ui/Input'
import { CopyButton } from '@/components/shared/CopyButton'
import { copyToClipboard, cn } from '@/utils/helpers'

export default function SignBridge() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('sign-bridge')
  const { cameraState, start, stop, flip, attach } = useCamera()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const cameraOn = cameraState === 'active'

  const [message, setMessage] = useState('')
  const [interim, setInterim] = useState('')
  const [segments, setSegments] = useState<string[]>([])
  const [recognising, setRecognising] = useState(false)
  const [shareError, setShareError] = useState<string | null>(null)
  const [copiedFallback, setCopiedFallback] = useState(false)

  const provider = signRecognitionService.getProvider()
  const recognitionAvailable = signRecognitionService.isRecognitionAvailable()

  // Wire provider results into composing state (no-op until Phase 4).
  const handleResultRef = useRef<(result: AslRecognitionResult) => void>(() => undefined)
  useEffect(() => {
    const unsubscribe = provider.onResult((result) => handleResultRef.current(result))
    return () => {
      unsubscribe()
    }
  }, [provider])
  handleResultRef.current = (result: AslRecognitionResult) => {
    if (result.interim) {
      setInterim(result.text)
    } else {
      setSegments((prev) => [...prev, result.text])
      setInterim('')
    }
  }

  const composed = [...segments, interim].join(' ').trim()

  const removeLastSegment = () => {
    setSegments((prev) => prev.slice(0, -1))
    setInterim('')
  }

  const clearMessage = () => {
    setSegments([])
    setInterim('')
    setMessage('')
  }

  const speakMessage = () => {
    const text = message.trim() || composed
    if (!text) return
    void textToSpeechService
      .speak(text, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
  }

  const shareMessage = async () => {
    const text = message.trim() || composed
    if (!text) return
    setShareError(null)
    if (navigator.share) {
      try {
        await navigator.share({ text })
      } catch {
        /* user cancelled the share sheet — not an error */
      }
    } else {
      const ok = await copyToClipboard(text)
      if (ok) {
        setCopiedFallback(true)
        setTimeout(() => setCopiedFallback(false), 2500)
      } else {
        setShareError(t('modules.sign-bridge.shareUnsupported'))
      }
    }
  }

  const startSigning = async () => {
    if (!cameraOn) {
      const ok = await start()
      if (!ok) return
    }
    // Recognition requires a connected provider (Phase 4). Camera-only
    // mode is NOT reported as active recognition.
    if (recognitionAvailable) {
      setRecognising(true)
    }
  }

  const stopSigning = () => {
    provider.stopRecognition()
    setRecognising(false)
    setInterim('')
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.sign-bridge.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.sign-bridge.description')}</p>
        </div>
      </div>

      <PhaseNotice phase={t('modules.sign-bridge.phase4Notice')}>
        <p>{t('modules.sign-bridge.privacy')}</p>
      </PhaseNotice>

      {/* Camera section */}
      <Card>
        <CardHeader
          title={t('modules.sign-bridge.cameraSection')}
          icon={<Video size={22} aria-hidden="true" className="text-purple-deep" />}
          actions={
            <div className="flex flex-col items-end gap-2">
              <StatusPill state={cameraOn ? 'on' : cameraState === 'denied' ? 'error' : 'off'}>
                {cameraOn ? t('modules.sign-bridge.cameraOn') : t('modules.sign-bridge.cameraOff')}
              </StatusPill>
              <StatusPill state={recognising ? 'on' : 'off'}>{t('modules.sign-bridge.recognitionStatus')}</StatusPill>
            </div>
          }
        />
        <CardContent>
          <div className="relative aspect-video rounded-2xl overflow-hidden bg-surface grid place-items-center">
            <video
              ref={(el) => {
                videoRef.current = el
                attach(el)
              }}
              className={cn('h-full w-full object-cover', !cameraOn && 'opacity-0')}
              muted
              playsInline
              aria-label={t('modules.sign-bridge.cameraSection')}
            />
            {!cameraOn && (
              <div className="absolute inset-0 grid place-items-center p-6">
                <EmptyState icon={<CameraOff size={28} aria-hidden="true" />} title={t('modules.sign-bridge.cameraOff')}>
                  {t('modules.sign-bridge.framingHint')}
                </EmptyState>
              </div>
            )}
            {cameraOn && (
              <div className="absolute top-3 left-3 rounded-lg bg-black/50 px-3 py-1.5 text-sm text-white">
                {t('modules.sign-bridge.framingHint')}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            {!recognising ? (
              <Button size="lg" onClick={() => void startSigning()}>
                <Hand size={20} aria-hidden="true" />
                {t('modules.sign-bridge.start')}
              </Button>
            ) : (
              <>
                <Button size="lg" variant="secondary" onClick={() => setRecognising(false)}>
                  <Pause size={20} aria-hidden="true" />
                  {t('modules.sign-bridge.pause')}
                </Button>
                <Button size="lg" variant="danger" onClick={stopSigning}>
                  <Square size={20} aria-hidden="true" />
                  {t('modules.sign-bridge.stop')}
                </Button>
              </>
            )}
            {cameraOn ? (
              <Button size="lg" variant="secondary" onClick={stop}>
                <CameraOff size={20} aria-hidden="true" />
                {t('modules.sign-bridge.cameraOff')}
              </Button>
            ) : (
              <Button size="lg" variant="secondary" onClick={() => void start()}>
                <Camera size={20} aria-hidden="true" />
                {t('modules.sign-bridge.cameraOn')}
              </Button>
            )}
            <Button size="lg" variant="secondary" onClick={() => void flip()} disabled={!cameraOn}>
              <Play size={20} aria-hidden="true" className="rotate-180" />
              <span className="sr-only sm:not-sr-only">{t('modules.sign-bridge.flipCamera')}</span>
            </Button>
          </div>

          {!recognitionAvailable && (
            <p className="mt-3 text-sm text-ink-soft">{t('modules.sign-bridge.recognitionUnavailable')}</p>
          )}
        </CardContent>
      </Card>

      {/* Live recognition */}
      <Card>
        <CardHeader title={t('modules.sign-bridge.liveRecognition')} />
        <CardContent>
          <div aria-live="polite" className="min-h-20 rounded-2xl bg-surface p-5 text-xl font-semibold text-ink">
            {interim || composed ? (
              <p>
                {segments.join(' ')}
                {interim && <span className="text-ink-soft"> {interim}</span>}
              </p>
            ) : (
              <EmptyState title={t('modules.sign-bridge.recognitionUnavailable')} />
            )}
          </div>
        </CardContent>
      </Card>

      {/* Message composition */}
      <Card>
        <CardHeader title={t('modules.sign-bridge.messageComposition')} />
        <CardContent>
          <TextArea
            rows={4}
            value={message || composed}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t('modules.sign-bridge.messagePlaceholder')}
            aria-label={t('modules.sign-bridge.messageComposition')}
            className="text-xl"
          />
          <div className="mt-4 flex flex-wrap gap-3">
            <Button variant="secondary" onClick={removeLastSegment} disabled={segments.length === 0 && !interim}>
              <Undo2 size={18} aria-hidden="true" />
              {t('modules.sign-bridge.removeLast')}
            </Button>
            <Button variant="secondary" onClick={clearMessage} disabled={!message && !composed}>
              <Trash2 size={18} aria-hidden="true" />
              {t('modules.sign-bridge.clearMessage')}
            </Button>
            <CopyButton text={message || composed} label={t('modules.sign-bridge.copyMessage')} />
            <Button onClick={speakMessage} disabled={!message.trim() && !composed}>
              <Volume2 size={18} aria-hidden="true" />
              {t('modules.sign-bridge.speakMessage')}
            </Button>
            <Button variant="secondary" onClick={() => void shareMessage()} disabled={!message.trim() && !composed}>
              <Share2 size={18} aria-hidden="true" />
              {t('modules.sign-bridge.shareMessage')}
            </Button>
          </div>
          {copiedFallback && (
            <p className="mt-3 text-sm text-ink-soft" aria-live="polite">
              {t('common.copied')}
            </p>
          )}
          {shareError && (
            <div className="mt-3">
              <Alert tone="error">{shareError}</Alert>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Gesture controls (future) */}
      <Card>
        <CardHeader title={t('modules.sign-bridge.gestureControls')} />
        <CardContent>
          <div className="flex flex-wrap gap-2.5">
            {(['finish', 'confirm', 'cancel', 'clear'] as const).map((key) => (
              <span
                key={key}
                className="inline-flex items-center gap-2 rounded-xl border border-dashed border-ink/20 bg-surface/50 px-4 py-2.5 text-sm font-medium text-ink-soft"
              >
                <Hand size={14} aria-hidden="true" />
                {t(`modules.sign-bridge.gestures.${key}`)}
              </span>
            ))}
          </div>
          <p className="mt-3 text-sm text-ink-soft">{t('modules.sign-bridge.gestureHint')}</p>
        </CardContent>
      </Card>
    </div>
  )
}
