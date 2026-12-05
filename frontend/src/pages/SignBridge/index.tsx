import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Circle,
  Copy,
  Hand,
  Maximize2,
  Minimize2,
  Share2,
  Sparkles,
  Square,
  Languages,
  Plus,
  Trash2,
  Undo2,
  Upload,
  Video,
  Volume2,
} from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useCamera } from '@/hooks/useCamera'
import signRecognitionService, { type AslRecognitionResult } from '@/services/signRecognitionService'
import textToSpeechService from '@/services/textToSpeechService'
import { api } from '@/services/api'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { TextArea, TextInput } from '@/components/ui/Input'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { cn, copyToClipboard, formatDuration } from '@/utils/helpers'
import { loadCustomSigns, saveCustomSigns, type CustomSign, type GestureSequence } from '@/services/signbridge/customSignModel'
import type { LocalAslSession, LocalRecognitionMode } from '@/services/signbridge/localAslSession'

type Mode = 'live' | 'record'

type RecorderState = 'idle' | 'recording' | 'processing'
type LocalLiveState = 'idle' | 'loading' | 'listening'

interface Segment {
  id: string
  text: string
  kind: 'letter' | 'word'
}

const isAlphabetLetter = (text: string) => /^[A-Z]$/.test(text)

const joinSegments = (items: Segment[]) => {
  let result = ''
  let previousKind: Segment['kind'] | null = null
  for (const item of items) {
    if (item.kind === 'letter') {
      if (result && previousKind === 'word' && !result.endsWith(' ')) result += ' '
      result += item.text
    } else {
      if (result && !result.endsWith(' ')) result += ' '
      result += item.text
    }
    previousKind = item.kind
  }
  return result
}

export default function SignBridge() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('sign-bridge')
  const { cameraState, start, stop, flip, attach } = useCamera()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraOn = cameraState === 'active'

  const [mode, setMode] = useState<Mode>('record')
  const [providerStatus, setProviderStatus] = useState(signRecognitionService.status)
  const [providerReason, setProviderReason] = useState(signRecognitionService.unavailableReason)
  const [recorderState, setRecorderState] = useState<RecorderState>('idle')
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [recognised, setRecognised] = useState<AslRecognitionResult[]>([])
  const [recogniseError, setRecogniseError] = useState<string | null>(null)
  const [segments, setSegments] = useState<Segment[]>([])
  const [message, setMessage] = useState('')
  const [messageHistory, setMessageHistory] = useState<string[]>([])
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenSize, setFullscreenSize] = useState<'lg' | 'xl' | 'xxl'>('xl')
  const [shareError, setShareError] = useState<string | null>(null)
  const [translation, setTranslation] = useState<{ language: string; text: string } | null>(null)
  const [translating, setTranslating] = useState(false)
  const [rewriteResult, setRewriteResult] = useState<string | null>(null)
  const [rewriting, setRewriting] = useState(false)
  const [aiAvailable, setAiAvailable] = useState(false)
  const [liveState, setLiveState] = useState<LocalLiveState>('idle')
  const [latestLocalLabel, setLatestLocalLabel] = useState('')
  const [liveRecognitionMode, setLiveRecognitionMode] = useState<LocalRecognitionMode>('combined')
  const [customSigns, setCustomSigns] = useState<CustomSign[]>(() => loadCustomSigns())
  const [customSignFormOpen, setCustomSignFormOpen] = useState(false)
  const [customSignLabel, setCustomSignLabel] = useState('')
  const [trainingSamples, setTrainingSamples] = useState<GestureSequence[]>([])
  const [capturingSample, setCapturingSample] = useState(false)
  const [sampleProgress, setSampleProgress] = useState<{ elapsedMs: number; detectedFrames: number; handDetected: boolean } | null>(null)
  const [customSignNotice, setCustomSignNotice] = useState<string | null>(null)

  // MediaRecorder machinery for Record & Translate.
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const liveGenerationRef = useRef(0)
  const localSessionRef = useRef<LocalAslSession | null>(null)

  // Provider availability + Gemini (for translate/improve) on mount.
  useEffect(() => {
    void signRecognitionService.checkAvailability().then((caps) => {
      setProviderStatus(signRecognitionService.status)
      setProviderReason(signRecognitionService.unavailableReason)
      setAiAvailable(caps?.available === true)
    })
    return () => {
      signRecognitionService.reset()
    }
  }, [])

  // Release the camera when leaving the module.
  useEffect(() => {
    return () => {
      liveGenerationRef.current += 1
      localSessionRef.current?.stop()
      localSessionRef.current = null
      if (timerRef.current) clearInterval(timerRef.current)
      cleanupRecorder()
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cleanupRecorder = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop()
      } catch {
        /* already stopped */
      }
    }
    recorderRef.current = null
    chunksRef.current = []
  }

  const providerReady = providerStatus === 'ready'

  // -- Record & Translate -----------------------------------------------------

  const startRecording = async () => {
    setRecogniseError(null)
    if (!cameraOn) {
      const ok = await start()
      if (!ok) return
    }
    if (typeof MediaRecorder === 'undefined') {
      setRecogniseError(t('modules.sign-bridge.recorderUnsupported'))
      return
    }
    const stream = (await import('@/services/cameraService')).default.getStream()
    if (!stream) {
      setRecogniseError(t('modules.sign-bridge.cameraUnavailable'))
      return
    }
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=VP9')
      ? 'video/webm;codecs=VP9'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : ''
    let recorder: MediaRecorder
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_000_000 }) : new MediaRecorder(stream)
    } catch {
      setRecogniseError(t('modules.sign-bridge.recorderUnsupported'))
      return
    }
    chunksRef.current = []
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunksRef.current.push(e.data)
      }
    }
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
      chunksRef.current = []
      if (blob.size > 0) void submitForRecognition(blob)
    }
    recorderRef.current = recorder
    recorder.start(500) // 500 ms timeslice, matching the SDK's chunk cadence
    setRecorderState('recording')
    setRecordSeconds(0)
    timerRef.current = setInterval(() => setRecordSeconds((s) => s + 1), 1000)
  }

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      try {
        recorderRef.current.stop()
      } catch {
        /* already stopping */
      }
    }
  }

  const stopLocalLive = () => {
    liveGenerationRef.current += 1
    localSessionRef.current?.stop()
    localSessionRef.current = null
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
    setLiveState('idle')
    setRecordSeconds(0)
  }

  const startLocalLive = async () => {
    if (liveState !== 'idle') return
    setRecogniseError(null)
    setLatestLocalLabel('')
    if (!cameraOn && !(await start())) return
    const video = videoRef.current
    if (!video) {
      setRecogniseError(t('modules.sign-bridge.cameraUnavailable'))
      return
    }
    const generation = ++liveGenerationRef.current
    setLiveState('loading')
    setRecordSeconds(0)
    timerRef.current = setInterval(() => setRecordSeconds((seconds) => seconds + 1), 1000)
    try {
      const { LocalAslSession } = await import('@/services/signbridge/localAslSession')
      const session = await LocalAslSession.create(
        liveRecognitionMode,
        customSigns,
        ({ text, kind, confidence }) => {
          if (generation !== liveGenerationRef.current) return
          setLatestLocalLabel(`${text}${confidence ? ` · ${Math.round(confidence * 100)}%` : ''}`)
          setRecognised((previous) => [...previous, { text, timestamp: new Date().toISOString(), interim: false }])
          appendSegments([{ id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, kind }])
          void textToSpeechService.speak(text.replaceAll('_', ' '), {
            lang: 'en-US',
            voiceURI: settings.ttsVoiceURI,
            rate: settings.ttsRate,
          }).catch(() => undefined)
        },
        (status, detail) => {
          if (generation !== liveGenerationRef.current) return
          if (status === 'error' && detail) setRecogniseError(detail)
          if (status === 'listening') setLiveState('listening')
        },
      )
      if (generation !== liveGenerationRef.current) {
        session.stop()
        return
      }
      localSessionRef.current = session
      session.start(video)
    } catch (error) {
      if (generation === liveGenerationRef.current) {
        if (timerRef.current) clearInterval(timerRef.current)
        timerRef.current = null
        setLiveState('idle')
        setRecordSeconds(0)
        setRecogniseError(error instanceof Error ? error.message : t('modules.sign-bridge.recognitionFailed'))
      }
    }
  }

  const selectLiveRecognitionMode = (nextMode: LocalRecognitionMode) => {
    setLiveRecognitionMode(nextMode)
    localSessionRef.current?.setMode(nextMode)
  }

  const recordCustomSignSample = async () => {
    const label = customSignLabel.trim()
    if (!label) {
      setCustomSignNotice(t('modules.sign-bridge.customSignMissingName'))
      return
    }
    if (customSigns.some((sign) => sign.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      setCustomSignNotice(t('modules.sign-bridge.customSignAlreadyExists'))
      return
    }
    const session = localSessionRef.current
    if (liveState !== 'listening' || !session) {
      setCustomSignNotice(t('modules.sign-bridge.customSignRequiresListening'))
      return
    }
    setCustomSignNotice(null)
    setCapturingSample(true)
    setSampleProgress({ elapsedMs: 0, detectedFrames: 0, handDetected: false })
    try {
      const sample = await session.recordExample(2800, setSampleProgress)
      setTrainingSamples((previous) => [...previous, sample].slice(0, 3))
    } catch (error) {
      setCustomSignNotice(error instanceof Error ? error.message : t('modules.sign-bridge.recognitionFailed'))
    } finally {
      setCapturingSample(false)
      setSampleProgress(null)
    }
  }

  const saveCustomSign = () => {
    const label = customSignLabel.trim()
    if (!label || trainingSamples.length !== 3) return
    const sign: CustomSign = {
      id: `custom-${Date.now()}`,
      label,
      samples: trainingSamples,
      createdAt: new Date().toISOString(),
    }
    const updated = [...customSigns, sign]
    try {
      saveCustomSigns(updated)
      setCustomSigns(updated)
      localSessionRef.current?.setCustomSigns(updated)
      selectLiveRecognitionMode('combined')
      setCustomSignLabel('')
      setTrainingSamples([])
      setCustomSignFormOpen(false)
      setCustomSignNotice(t('modules.sign-bridge.customSignSaved'))
    } catch (error) {
      setCustomSignNotice(error instanceof Error ? error.message : t('modules.sign-bridge.recognitionFailed'))
    }
  }

  const deleteCustomSign = (id: string) => {
    const updated = customSigns.filter((sign) => sign.id !== id)
    try {
      saveCustomSigns(updated)
      setCustomSigns(updated)
      localSessionRef.current?.setCustomSigns(updated)
      setCustomSignNotice(t('modules.sign-bridge.customSignDeleted'))
    } catch (error) {
      setCustomSignNotice(error instanceof Error ? error.message : t('modules.sign-bridge.recognitionFailed'))
    }
  }

  const submitForRecognition = async (blob: Blob) => {
    setRecorderState('processing')
    setRecogniseError(null)
    try {
      const results = await signRecognitionService.recogniseVideo(blob)
      if (results.length > 0) {
        setRecognised((prev) => [...prev, ...results])
        appendSegments(results.map((r) => ({
          id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text: r.text,
          kind: isAlphabetLetter(r.text) ? 'letter' : 'word',
        })))
      } else {
        setRecogniseError(t('modules.sign-bridge.noSignsRecognised'))
      }
    } catch (err) {
      setRecogniseError(err instanceof Error ? friendlyError(err.message) : t('modules.sign-bridge.recognitionFailed'))
    } finally {
      setRecorderState('idle')
      setRecordSeconds(0)
    }
  }

  const friendlyError = (message: string) => {
    if (message.includes('not configured')) return t('modules.sign-bridge.providerUnavailable')
    if (message.includes('quota')) return t('modules.sign-bridge.quotaExhausted')
    if (message.includes('rejected the API key')) return t('modules.sign-bridge.invalidKey')
    if (message.includes('timed out')) return t('modules.sign-bridge.timeout')
    return t('modules.sign-bridge.recognitionFailed')
  }

  const uploadVideo = async (file: File) => {
    await submitForRecognition(file)
  }

  // -- Message composer ---------------------------------------------------------

  const composedMessage = () => message || joinSegments(segments)

  const pushHistory = () => {
    setMessageHistory((prev) => [...prev.slice(-9), message])
  }

  const appendSegments = (newSegments: Segment[]) => {
    // Recognised segments append below any manual edits without overwriting
    // them: once the user edits, the message field is the source of truth.
    if (message.trim()) {
      const addition = joinSegments(newSegments)
      pushHistory()
      setMessage((prev) => (prev.trim() ? `${prev} ${addition}` : addition))
    } else {
      setSegments((prev) => [...prev, ...newSegments])
    }
  }

  const removeLastSegment = () => {
    if (message.trim()) {
      pushHistory()
      setMessage((prev) => prev.trim())
      return
    }
    setSegments((prev) => prev.slice(0, -1))
  }

  const addSpace = () => {
    if (message.trim()) {
      pushHistory()
      setMessage((previous) => `${previous.trimEnd()} `)
    } else {
      setSegments((previous) => [...previous, {
        id: `space-${Date.now()}`,
        text: ' ',
        kind: 'letter',
      }])
    }
  }

  const undoEdit = () => {
    if (messageHistory.length === 0) return
    setMessage(messageHistory[messageHistory.length - 1])
    setMessageHistory((prev) => prev.slice(0, -1))
  }

  const clearMessage = () => {
    pushHistory()
    setSegments([])
    setMessage('')
    setRecognised([])
    setTranslation(null)
    setRewriteResult(null)
  }

  const onEditMessage = (text: string) => {
    // First edit snapshots the composed segments into the editable field.
    if (!message.trim() && segments.length > 0 && text !== composedMessage()) {
      pushHistory()
      setMessage(composedMessage())
    }
    setTranslation(null)
    setRewriteResult(null)
    setMessage(text)
    if (text.trim() === '' && segments.length === 0) {
      setMessageHistory([])
    }
  }

  const speakMessage = () => {
    const text = composedMessage().trim()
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
    const text = (translation?.text ?? composedMessage()).trim()
    if (!text) return
    setShareError(null)
    if (navigator.share) {
      try {
        await navigator.share({ text })
      } catch {
        /* user cancelled */
      }
    } else {
      const ok = await copyToClipboard(text)
      if (!ok) setShareError(t('modules.sign-bridge.shareUnsupported'))
    }
  }

  const translateMessage = async (language: string) => {
    const text = composedMessage().trim()
    if (!text || !aiAvailable) return
    setTranslating(true)
    setShareError(null)
    try {
      const result = await api.post<{ translations: string[] }>('/api/translate', {
        texts: [text],
        outputLanguage: language,
      })
      setTranslation({ language, text: result.translations[0] ?? '' })
    } catch {
      setShareError(t('modules.sign-bridge.translateFailed'))
    } finally {
      setTranslating(false)
    }
  }

  const improveMessage = async (modeKey: string) => {
    const text = composedMessage().trim()
    if (!text || !aiAvailable) return
    setRewriting(true)
    setShareError(null)
    try {
      const result = await api.post<{ message: string }>('/api/communication/rewrite', {
        message: text,
        mode: modeKey,
      })
      setRewriteResult(result.message)
    } catch {
      setShareError(t('modules.sign-bridge.translateFailed'))
    } finally {
      setRewriting(false)
    }
  }

  // -- Full-screen communication card -------------------------------------------

  if (fullscreen) {
    const text = (translation?.text ?? composedMessage()).trim()
    const sizeClass = { lg: 'text-4xl', xl: 'text-6xl', xxl: 'text-8xl' }[fullscreenSize]
    return (
      <div className="fixed inset-0 z-50 bg-white flex flex-col items-center justify-center p-8" role="dialog" aria-label={t('modules.speak-for-me.fullscreenTitle')}>
        <p className={cn('max-w-4xl text-center font-extrabold leading-tight break-words text-ink', sizeClass)}>{text}</p>
        <div className="absolute bottom-8 flex flex-wrap justify-center gap-3">
          <Button variant="secondary" onClick={() => setFullscreenSize(fullscreenSize === 'lg' ? 'xl' : fullscreenSize === 'xl' ? 'xxl' : 'lg')}>
            {t('modules.speak-for-me.adjustSize')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => setFullscreen(false)}>
            <Minimize2 size={20} aria-hidden="true" />
            {t('modules.speak-for-me.exitFullscreen')}
          </Button>
        </div>
      </div>
    )
  }

  // -- render ---------------------------------------------------------------------

  const statusPill =
    recorderState === 'processing'
      ? { state: 'off' as const, label: t('modules.sign-bridge.states.processing') }
      : recorderState === 'recording'
        ? { state: 'on' as const, label: t('modules.sign-bridge.states.recording') }
        : providerReady
          ? { state: 'on' as const, label: t('modules.sign-bridge.states.ready') }
          : { state: 'error' as const, label: t('modules.sign-bridge.states.unavailable') }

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
          <p className="mt-1 text-sm text-ink-soft">
            {t('modules.sign-bridge.signLanguage')}: {t('modules.sign-bridge.asl')}
          </p>
        </div>
      </div>

      {mode === 'record' && !providerReady && (
        <Alert tone="warning">
          <p>{t('modules.sign-bridge.providerUnavailable')}</p>
          <p className="mt-1 text-sm">{providerReason}</p>
        </Alert>
      )}

      {/* Mode switch */}
      <div role="tablist" aria-label={t('modules.sign-bridge.name')} className="grid grid-cols-2 gap-2.5">
        {(
          [
            ['record', t('modules.sign-bridge.modes.record'), Video],
            ['live', t('modules.sign-bridge.modes.live'), Hand],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            aria-selected={mode === key}
            onClick={() => {
              if (key !== 'live' && liveState !== 'idle') stopLocalLive()
              setMode(key)
            }}
            className={cn(
              'flex items-center justify-center gap-2 rounded-2xl px-3 py-3.5 font-bold tap-target transition-colors border-2',
              mode === key ? 'bg-mint-soft border-purple-deep text-ink' : 'bg-surface border-transparent text-ink-soft hover:text-ink',
            )}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {mode === 'live' && (
        <>
          <Alert tone="info">
            <p>{t('modules.sign-bridge.localLiveIntro')}</p>
            <p className="mt-1 text-sm">{t('modules.sign-bridge.localLivePrivacy')}</p>
            <p className="mt-1 text-sm">{t('modules.sign-bridge.spellSequenceHint')}</p>
          </Alert>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('modules.sign-bridge.liveRecognitionMode')}>
            {(['spelling', 'combined'] as const).map((recognitionMode) => (
              <Button
                key={recognitionMode}
                size="sm"
                variant={liveRecognitionMode === recognitionMode ? 'primary' : 'secondary'}
                onClick={() => selectLiveRecognitionMode(recognitionMode)}
                disabled={liveState === 'loading'}
                aria-pressed={liveRecognitionMode === recognitionMode}
              >
                {recognitionMode === 'spelling'
                  ? t('modules.sign-bridge.liveSpellingMode')
                  : `${t('modules.sign-bridge.liveCombinedMode')} (${customSigns.length})`}
              </Button>
            ))}
          </div>
          <p className="text-sm text-ink-soft">{t('modules.sign-bridge.spellSequenceHint')}</p>
          <Card>
            <CardHeader
              title={t('modules.sign-bridge.mySignsTitle')}
              description={t('modules.sign-bridge.mySignsHint')}
              icon={<Hand size={19} aria-hidden="true" className="text-purple-deep" />}
              actions={(
                <Button size="sm" variant="secondary" onClick={() => {
                  setCustomSignFormOpen((open) => !open)
                  setCustomSignNotice(null)
                }}>
                  <Plus size={16} aria-hidden="true" />
                  {t('modules.sign-bridge.addCustomSign')}
                </Button>
              )}
            />
            <CardContent className="space-y-3">
              {customSignNotice && <p className="text-sm text-ink-soft" aria-live="polite">{customSignNotice}</p>}
              {customSigns.length === 0 && (
                <p className="text-sm text-ink-soft">{t('modules.sign-bridge.noCustomSigns')}</p>
              )}
              {customSigns.map((sign) => (
                <div key={sign.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2">
                  <div>
                    <p className="font-semibold">{sign.label}</p>
                    <p className="text-xs text-ink-soft">{sign.samples.length} {t('modules.sign-bridge.sampleLabel').toLocaleLowerCase()}</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => deleteCustomSign(sign.id)} aria-label={`${t('modules.sign-bridge.deleteCustomSign')}: ${sign.label}`}>
                    <Trash2 size={16} aria-hidden="true" />
                  </Button>
                </div>
              ))}
              {customSignFormOpen && (
                <div className="space-y-3 rounded-xl border border-ink/10 p-3">
                  <TextInput
                    value={customSignLabel}
                    onChange={(event) => setCustomSignLabel(event.target.value)}
                    placeholder={t('modules.sign-bridge.customSignPlaceholder')}
                    aria-label={t('modules.sign-bridge.customSignName')}
                    maxLength={40}
                    disabled={capturingSample || trainingSamples.length > 0}
                  />
                  <p className="text-sm text-ink-soft">{t('modules.sign-bridge.customSignTrainingHint')}</p>
                  <p className="text-sm font-semibold" aria-live="polite">
                    {t('modules.sign-bridge.sampleLabel')}: {trainingSamples.length}/3
                  </p>
                  {capturingSample && sampleProgress && (
                    <p className="text-sm text-ink-soft" role="status" aria-live="polite">
                      {t('modules.sign-bridge.recordingSignSample')} {((sampleProgress.elapsedMs / 1000)).toFixed(1)}s · {sampleProgress.detectedFrames} {t('modules.sign-bridge.customSignHandFrames')} · {t(sampleProgress.handDetected ? 'modules.sign-bridge.customSignHandDetected' : 'modules.sign-bridge.customSignHandMissing')}
                    </p>
                  )}
                  {liveState === 'idle' ? (
                    <Button size="sm" onClick={() => void startLocalLive()}>
                      <Hand size={16} aria-hidden="true" />
                      {t('modules.sign-bridge.startLiveForTraining')}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => void recordCustomSignSample()} disabled={liveState !== 'listening' || capturingSample || trainingSamples.length >= 3}>
                      <Circle size={14} className={capturingSample ? 'fill-red-500 text-red-500' : undefined} aria-hidden="true" />
                      {capturingSample ? t('modules.sign-bridge.recordingSignSample') : t('modules.sign-bridge.recordSignSample')}
                    </Button>
                  )}
                  {trainingSamples.length === 3 && (
                    <Button size="sm" variant="secondary" onClick={saveCustomSign}>
                      {t('modules.sign-bridge.saveCustomSign')}
                    </Button>
                  )}
                  {trainingSamples.length > 0 && (
                    <Button size="sm" variant="secondary" onClick={() => setTrainingSamples([])} disabled={capturingSample}>
                      {t('modules.sign-bridge.clearSamples')}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
      {mode === 'record' && (
        <Alert tone="info">
          <p>{t('modules.sign-bridge.geminiRecordIntro')}</p>
        </Alert>
      )}

      {/* Camera + recording */}
      <Card>
        <CardHeader
          title={t('modules.sign-bridge.cameraSection')}
          icon={<Video size={20} aria-hidden="true" className="text-purple-deep" />}
          actions={
            <div className="flex flex-col items-end gap-2">
              <StatusPill state={cameraOn ? 'on' : cameraState === 'denied' ? 'error' : 'off'}>
                {cameraOn ? t('modules.sign-bridge.cameraOn') : t('modules.sign-bridge.cameraOff')}
              </StatusPill>
              <StatusPill
                state={mode === 'live'
                  ? liveState === 'listening'
                    ? 'on'
                    : liveState === 'loading' ? 'off' : 'off'
                  : statusPill.state}
                pulse={recorderState === 'recording' || liveState === 'listening'}
              >
                {mode === 'live'
                  ? liveState === 'loading'
                    ? t('modules.sign-bridge.localLoading')
                    : liveState === 'listening'
                      ? t('modules.sign-bridge.localListening')
                      : t('modules.sign-bridge.localReady')
                  : statusPill.label}
              </StatusPill>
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
              <div className="absolute top-3 left-3 rounded-lg bg-black/50 px-3 py-1.5 text-sm text-white max-w-[80%]">
                {t('modules.sign-bridge.framingHint')}
              </div>
            )}
            {(recorderState === 'recording' || liveState !== 'idle') && (
              <div className="absolute top-3 right-3 flex items-center gap-2 rounded-lg bg-black/60 px-3 py-1.5 text-sm text-white" role="status">
                <Circle size={10} className="fill-red-500 text-red-500" aria-hidden="true" />
                {formatDuration(recordSeconds)}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            {recorderState === 'idle' && mode === 'record' && (
              <>
                <Button size="lg" onClick={() => void startRecording()}>
                  <Circle size={18} className="fill-red-500 text-red-500" aria-hidden="true" />
                  {t('modules.sign-bridge.startRecording')}
                </Button>
                <Button size="lg" variant="secondary" onClick={() => fileInputRef.current?.click()}>
                  <Upload size={18} aria-hidden="true" />
                  {t('modules.sign-bridge.uploadVideo')}
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/webm,video/mp4,video/quicktime,.webm,.mp4,.mov"
                  className="sr-only"
                  aria-label={t('modules.sign-bridge.uploadVideo')}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void uploadVideo(file)
                    e.target.value = ''
                  }}
                />
              </>
            )}
            {mode === 'live' && liveState === 'idle' && (
              <Button size="lg" onClick={() => void startLocalLive()}>
                <Hand size={18} aria-hidden="true" />
                {t('modules.sign-bridge.startLocalLive')}
              </Button>
            )}
            {mode === 'live' && liveState !== 'idle' && (
              <Button size="lg" variant="danger" onClick={stopLocalLive}>
                <Square size={18} aria-hidden="true" />
                {t('modules.sign-bridge.stopLocalLive')}
              </Button>
            )}
            {mode === 'live' && latestLocalLabel && (
              <p className="self-center text-sm text-ink-soft" aria-live="polite">
                {t('modules.sign-bridge.latestGuess')}: <strong>{latestLocalLabel}</strong>
              </p>
            )}
            {recorderState === 'recording' && (
              <Button size="lg" variant="danger" onClick={stopRecording}>
                <Square size={18} aria-hidden="true" />
                {t('modules.sign-bridge.stopAndTranslate')}
              </Button>
            )}
            {recorderState === 'processing' && (
              <p className="text-ink-soft py-3">{t('modules.sign-bridge.processing')}</p>
            )}
            {cameraOn ? (
              <>
                <Button size="lg" variant="secondary" onClick={stop} disabled={recorderState !== 'idle' || liveState !== 'idle'}>
                  <CameraOff size={18} aria-hidden="true" />
                  {t('modules.sign-bridge.cameraOff')}
                </Button>
                <Button size="lg" variant="secondary" onClick={() => void flip()} disabled={recorderState !== 'idle' || liveState !== 'idle'}>
                  <Camera size={18} aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">{t('modules.sign-bridge.flipCamera')}</span>
                </Button>
              </>
            ) : (
              recorderState === 'idle' && (
                <Button size="lg" variant="secondary" onClick={() => void start()}>
                  <Camera size={18} aria-hidden="true" />
                  {t('modules.sign-bridge.cameraOn')}
                </Button>
              )
            )}
          </div>
        </CardContent>
      </Card>

      {/* Recognition results */}
      <Card>
        <CardHeader title={t('modules.sign-bridge.recognitionResults')} />
        <CardContent>
          {recognised.length === 0 ? (
            <EmptyState title={t('modules.sign-bridge.noResultsYet')}>
              {t('modules.sign-bridge.noResultsHint')}
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {recognised.map((r, i) => (
                <li key={i} className="rounded-2xl bg-surface border border-ink/10 px-4 py-3">
                  <p className="text-lg text-ink leading-relaxed">{r.text}</p>
                </li>
              ))}
            </ul>
          )}
          {recogniseError && (
            <div className="mt-3">
              <Alert tone="error">{recogniseError}</Alert>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Message composer */}
      <Card>
        <CardHeader title={t('modules.sign-bridge.composer')} description={t('modules.sign-bridge.composerHint')} />
        <CardContent>
          <TextArea
            rows={4}
            value={message || joinSegments(segments)}
            onChange={(e) => onEditMessage(e.target.value)}
            placeholder={t('modules.sign-bridge.composerPlaceholder')}
            aria-label={t('modules.sign-bridge.composer')}
            className="text-xl"
          />
          {segments.length > 0 && !message.trim() && (
            <p className="mt-2 text-sm text-ink-soft">
              {t('modules.sign-bridge.segments')}: {segments.length}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button variant="secondary" onClick={removeLastSegment} disabled={segments.length === 0 && !message.trim()}>
              <Undo2 size={18} aria-hidden="true" />
              {t('modules.sign-bridge.removeLast')}
            </Button>
            <Button variant="secondary" onClick={addSpace} disabled={!composedMessage().trim()}>
              {t('modules.sign-bridge.addSpace')}
            </Button>
            <Button variant="secondary" onClick={undoEdit} disabled={messageHistory.length === 0}>
              <Trash2 size={18} aria-hidden="true" className="rotate-180" />
              {t('modules.sign-bridge.undo')}
            </Button>
            <Button variant="secondary" onClick={clearMessage} disabled={!message.trim() && segments.length === 0}>
              <Trash2 size={18} aria-hidden="true" />
              {t('modules.sign-bridge.clearMessage')}
            </Button>
            <Button variant="secondary" onClick={async () => void copyToClipboard(composedMessage())} disabled={!composedMessage().trim()}>
              <Copy size={18} aria-hidden="true" />
              {t('modules.speak-for-me.copyMessage')}
            </Button>
            <Button onClick={speakMessage} disabled={!composedMessage().trim()}>
              <Volume2 size={18} aria-hidden="true" />
              {t('modules.speak-for-me.speakMessage')}
            </Button>
            <Button variant="secondary" onClick={() => void shareMessage()} disabled={!composedMessage().trim()}>
              <Share2 size={18} aria-hidden="true" />
              {t('modules.speak-for-me.shareMessage')}
            </Button>
            <Button variant="secondary" onClick={() => setFullscreen(true)} disabled={!composedMessage().trim()}>
              <Maximize2 size={18} aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t('modules.speak-for-me.fullscreen')}</span>
            </Button>
          </div>
          {shareError && (
            <div className="mt-3">
              <Alert tone="error">{shareError}</Alert>
            </div>
          )}

          {/* Translation */}
          <div className="mt-6 rounded-2xl border border-lavender-soft bg-lavender-soft/25 p-4">
            <p className="font-bold text-ink flex items-center gap-2">
              <Languages size={18} aria-hidden="true" className="text-purple-deep" />
              {t('modules.sign-bridge.translation')}
            </p>
            <div className="mt-3 flex flex-wrap gap-2.5">
              {(['ms', 'zh'] as const).map((lang) => (
                <Button
                  key={lang}
                  variant="secondary"
                  size="sm"
                  onClick={() => void translateMessage(lang)}
                  disabled={!aiAvailable || !composedMessage().trim() || translating}
                >
                  {lang === 'ms' ? 'Bahasa Melayu' : '中文'}
                </Button>
              ))}
            </div>
            {!aiAvailable && <p className="mt-2 text-sm text-ink-soft">{t('modules.talk-together.aiUnavailable')}</p>}
            {translation && (
              <div className="mt-3 rounded-xl bg-white p-4">
                <p className="text-xs font-bold text-ink-soft uppercase mb-1">{t('modules.sign-bridge.translatedLabel')}</p>
                <p className="text-lg text-ink leading-relaxed">{translation.text}</p>
              </div>
            )}
          </div>

          {/* AI improve */}
          <div className="mt-4 rounded-2xl border border-lavender-soft bg-lavender-soft/25 p-4">
            <p className="font-bold text-ink flex items-center gap-2">
              <Sparkles size={18} aria-hidden="true" className="text-purple-deep" />
              {t('modules.speak-for-me.aiHelp')}
            </p>
            <div className="mt-3 flex flex-wrap gap-2.5">
              {(['improve', 'clearer', 'polite', 'shorten'] as const).map((modeKey) => (
                <Button
                  key={modeKey}
                  variant="secondary"
                  size="sm"
                  onClick={() => void improveMessage(modeKey)}
                  disabled={!aiAvailable || !composedMessage().trim() || rewriting}
                >
                  {t(`modules.speak-for-me.rewriteModes.${modeKey}`)}
                </Button>
              ))}
            </div>
            {rewriting && <p className="mt-2 text-sm text-ink-soft">{t('common.loading')}</p>}
            {rewriteResult && (
              <div className="mt-3 rounded-xl bg-white p-4">
                <p className="text-lg text-ink leading-relaxed">{rewriteResult}</p>
                <div className="mt-3 flex gap-2.5">
                  <Button
                    size="sm"
                    onClick={() => {
                      pushHistory()
                      setMessage(rewriteResult)
                      setSegments([])
                      setRewriteResult(null)
                    }}
                  >
                    {t('modules.speak-for-me.useRewrite')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setRewriteResult(null)}>
                    {t('common.cancel')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <p className="text-sm text-ink-soft">{t('modules.sign-bridge.privacy')}</p>
    </div>
  )
}
