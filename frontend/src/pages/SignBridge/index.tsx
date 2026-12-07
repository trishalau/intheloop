import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Circle,
  Copy,
  Hand,
  Languages,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Share2,
  Square,
  Plus,
  Trash2,
  Undo2,
  Video,
  Volume2,
} from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useCamera } from '@/hooks/useCamera'
import cameraService from '@/services/cameraService'
import signRecognitionService, { type AslRecognitionResult } from '@/services/signRecognitionService'
import textToSpeechService from '@/services/textToSpeechService'
import { api } from '@/services/api'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Select } from '@/components/ui/Select'
import { TextArea, TextInput } from '@/components/ui/Input'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { cn, copyToClipboard } from '@/utils/helpers'
import { loadCustomSigns, matchCustomSign, reviewCustomSignSamples, saveCustomSigns, type CustomSign, type CustomSignHandMode, type GestureSequence, type SignHandSide } from '@/services/signbridge/customSignModel'
import type { LocalAslSession } from '@/services/signbridge/localAslSession'


type LocalLiveState = 'idle' | 'loading' | 'listening' | 'waiting' | 'training'

// Use enough frames for stable template matching; matching still needs two
// consecutive results before a sign is added.
const LIVE_RECOGNITION_WINDOW_MS = 1000
const CUSTOM_SIGN_TEST_WINDOW_MS = 1000
const CUSTOM_SIGN_SAMPLE_DURATIONS_MS = [1000, 1300, 700]
const CUSTOM_SIGN_SAMPLE_PACES = ['normal', 'slower', 'faster'] as const
const MAX_CUSTOM_SIGN_SAMPLES = CUSTOM_SIGN_SAMPLE_DURATIONS_MS.length
const CUSTOM_SIGN_HAND_MODES: SignHandSide[] = ['left', 'right']

interface TrainingSample {
  sequence: GestureSequence
  handSide: SignHandSide
}

interface Segment {
  id: string
  text: string
  kind: 'word' | 'space'
}

const joinSegments = (items: Segment[]) => {
  let result = ''
  for (const item of items) {
    if (item.kind === 'space') result = `${result.trimEnd()} `
    else result = result ? `${result.trimEnd()} ${item.text}` : item.text
  }
  return result
}

export default function SignBridge() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('sign-bridge')
  const { cameraState, start, stop, flip, attach } = useCamera()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const trainingPreviewRef = useRef<HTMLVideoElement | null>(null)
  const cameraOn = cameraState === 'active'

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
  const [aiAvailable, setAiAvailable] = useState(false)
  const [liveState, setLiveState] = useState<LocalLiveState>('idle')
  const [latestLocalLabel, setLatestLocalLabel] = useState('')
  const [customSigns, setCustomSigns] = useState<CustomSign[]>(() => loadCustomSigns())
  const [customSignFormOpen, setCustomSignFormOpen] = useState(false)
  const [customSignLabel, setCustomSignLabel] = useState('')
  const [trainingHandMode, setTrainingHandMode] = useState<CustomSignHandMode>('one')
  const [trainingSamples, setTrainingSamples] = useState<TrainingSample[]>([])
  const [capturingSample, setCapturingSample] = useState(false)
  const [testingSign, setTestingSign] = useState(false)
  const [sampleProgress, setSampleProgress] = useState<{ elapsedMs: number; detectedFrames: number; handDetected: boolean } | null>(null)
  const [customSignNotice, setCustomSignNotice] = useState<string | null>(null)
  const [testSignPassed, setTestSignPassed] = useState(false)
  const [testSignNotice, setTestSignNotice] = useState<string | null>(null)
  const expectedSampleCount = trainingHandMode === 'one' ? MAX_CUSTOM_SIGN_SAMPLES * CUSTOM_SIGN_HAND_MODES.length : MAX_CUSTOM_SIGN_SAMPLES
  const leftSampleCount = trainingSamples.filter(({ handSide }) => handSide === 'left').length
  const rightSampleCount = trainingSamples.filter(({ handSide }) => handSide === 'right').length
  const currentTrainingHand: SignHandSide = trainingHandMode === 'both'
    ? 'both'
    : leftSampleCount < MAX_CUSTOM_SIGN_SAMPLES ? 'left' : 'right'
  const currentPaceIndex = trainingHandMode === 'one'
    ? currentTrainingHand === 'left' ? leftSampleCount : rightSampleCount
    : trainingSamples.length
  const sampleReview = trainingSamples.length === expectedSampleCount
    ? reviewCustomSignSamples(
        trainingSamples.map(({ sequence }) => sequence),
        trainingSamples.map(({ handSide }) => handSide),
      )
    : null
  const currentPace = CUSTOM_SIGN_SAMPLE_PACES[currentPaceIndex] ?? 'normal'
  const localSessionActive = liveState === 'listening' || liveState === 'training'

  useEffect(() => {
    const preview = trainingPreviewRef.current
    if (!preview) return
    const stream = cameraOn ? cameraService.getStream() : null
    if (preview.srcObject !== stream) preview.srcObject = stream
    if (stream) void preview.play().catch(() => undefined)
  }, [cameraOn, customSignFormOpen])

  // MediaRecorder machinery for Record & Translate.
  const liveGenerationRef = useRef(0)
  const localSessionRef = useRef<LocalAslSession | null>(null)

  useEffect(() => {
    localSessionRef.current?.setTrainingMode(customSignFormOpen)
  }, [customSignFormOpen])

  // Provider availability for the optional Record & Translate feature.
  useEffect(() => {
    void signRecognitionService.checkAvailability()
    return () => {
      signRecognitionService.reset()
    }
  }, [])

  // Gemini availability for live-mode translation.
  useEffect(() => {
    void api
      .capabilities()
      .then((caps) => setAiAvailable(caps.gemini === true))
      .catch(() => setAiAvailable(false))
  }, [])

  // Release the camera when leaving the module.
  useEffect(() => {
    return () => {
      liveGenerationRef.current += 1
      localSessionRef.current?.stop()
      localSessionRef.current = null
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const stopLocalLive = () => {
    liveGenerationRef.current += 1
    localSessionRef.current?.stop()
    localSessionRef.current = null
    setLiveState('idle')
  }

  const flipCameraAndSyncPreview = async () => {
    if (!(await flip())) return
    const preview = trainingPreviewRef.current
    const stream = cameraService.getStream()
    if (preview && stream) {
      preview.srcObject = stream
      void preview.play().catch(() => undefined)
    }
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
    try {
      const { LocalAslSession } = await import('@/services/signbridge/localAslSession')
      const session = await LocalAslSession.create(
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
          if (status === 'waiting') setLiveState('waiting')
          if (status === 'training') setLiveState('training')
        },
        LIVE_RECOGNITION_WINDOW_MS,
      )
      if (generation !== liveGenerationRef.current) {
        session.stop()
        return
      }
      localSessionRef.current = session
      session.setTrainingMode(customSignFormOpen)
      session.start(video)
    } catch (error) {
      if (generation === liveGenerationRef.current) {
        setLiveState('idle')
        setRecogniseError(error instanceof Error ? error.message : t('modules.sign-bridge.recognitionFailed'))
      }
    }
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
    if (!localSessionActive || !session) {
      setCustomSignNotice(t('modules.sign-bridge.customSignRequiresListening'))
      return
    }
    setCustomSignNotice(null)
    setTestSignPassed(false)
    setTestSignNotice(null)
    setTestingSign(false)
    setCapturingSample(true)
    setSampleProgress({ elapsedMs: 0, detectedFrames: 0, handDetected: false })
    try {
      const duration = CUSTOM_SIGN_SAMPLE_DURATIONS_MS[currentPaceIndex] ?? 2800
      const sample = await session.recordExample(duration, setSampleProgress, currentTrainingHand)
      setTrainingSamples((previous) => [...previous, { sequence: sample, handSide: currentTrainingHand }].slice(0, expectedSampleCount))
    } catch (error) {
      setCustomSignNotice(error instanceof Error ? error.message : t('modules.sign-bridge.recognitionFailed'))
    } finally {
      setCapturingSample(false)
      setSampleProgress(null)
    }
  }

  const testCustomSign = async () => {
    if (trainingSamples.length !== expectedSampleCount || !sampleReview?.consistent) return
    const label = customSignLabel.trim()
    const session = localSessionRef.current
    if (!localSessionActive || !session || !label) {
      setTestSignNotice(t('modules.sign-bridge.customSignRequiresListening'))
      return
    }
    setCapturingSample(true)
    setTestingSign(true)
    setTestSignPassed(false)
    setTestSignNotice(null)
    setSampleProgress({ elapsedMs: 0, detectedFrames: 0, handDetected: false })
    try {
      const draft: CustomSign = {
        id: 'signbridge-test-candidate',
        label,
        handMode: trainingHandMode,
        sampleHandSides: trainingSamples.map(({ handSide }) => handSide),
        samples: trainingSamples.map(({ sequence }) => sequence),
        createdAt: new Date().toISOString(),
      }
      const handsToTest: SignHandSide[] = trainingHandMode === 'one' ? ['left', 'right'] : ['both']
      let failedMatch: ReturnType<typeof matchCustomSign> = null
      let didPassAllHands = true
      for (const handSide of handsToTest) {
        const testSequence = await session.recordExample(CUSTOM_SIGN_TEST_WINDOW_MS, setSampleProgress, handSide)
        // Validate the new template on its own. Existing signs should not make
        // the training check fail just because the gestures are close; live
        // recognition still compares against every saved sign.
        const match = matchCustomSign(testSequence, [draft], handSide)
        if (match?.sign.id !== draft.id) {
          didPassAllHands = false
          failedMatch = match
          break
        }
      }
      if (didPassAllHands) {
        setTestSignPassed(true)
        setTestSignNotice(t('modules.sign-bridge.customSignTestPassed'))
      } else if (failedMatch) {
        setTestSignNotice(`${t('modules.sign-bridge.customSignTestMatchedOther')} ${failedMatch.sign.label}.`)
      } else {
        setTestSignNotice(t('modules.sign-bridge.customSignTestFailed'))
      }
    } catch (error) {
      setTestSignNotice(error instanceof Error ? error.message : t('modules.sign-bridge.recognitionFailed'))
    } finally {
      setCapturingSample(false)
      setTestingSign(false)
      setSampleProgress(null)
    }
  }

  const saveCustomSign = () => {
    const label = customSignLabel.trim()
    if (!label || trainingSamples.length !== expectedSampleCount || !testSignPassed) return
    const sequences = trainingSamples.map(({ sequence }) => sequence)
    const review = reviewCustomSignSamples(sequences, trainingSamples.map(({ handSide }) => handSide))
    if (!review.consistent) {
      setCustomSignNotice(t('modules.sign-bridge.customSignSamplesInconsistent'))
      return
    }
    const sign: CustomSign = {
      id: `custom-${Date.now()}`,
      label,
      handMode: trainingHandMode,
      sampleHandSides: trainingSamples.map(({ handSide }) => handSide),
      samples: sequences,
      createdAt: new Date().toISOString(),
    }
    const updated = [...customSigns, sign]
    try {
      saveCustomSigns(updated)
      setCustomSigns(updated)
      localSessionRef.current?.setCustomSigns(updated)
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

  const removeTrainingSample = (index: number) => {
    setTrainingSamples((previous) => previous.filter((_, sampleIndex) => sampleIndex !== index))
    setCustomSignNotice(null)
    setTestSignPassed(false)
    setTestSignNotice(null)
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
        kind: 'space',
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
  }

  const onEditMessage = (text: string) => {
    // First edit snapshots the composed segments into the editable field.
    if (!message.trim() && segments.length > 0 && text !== composedMessage()) {
      pushHistory()
      setMessage(composedMessage())
    }
    setMessage(text)
    setTranslation(null)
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

  const shareMessage = async () => {
    const text = (translation ? translation.text : composedMessage()).trim()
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

  // -- Full-screen communication card -------------------------------------------

  if (fullscreen) {
    const text = (translation ? translation.text : composedMessage()).trim()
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

      <Alert tone="info">
        <p>{t('modules.sign-bridge.localLiveIntro')}</p>
        <p className="mt-1 text-sm">{t('modules.sign-bridge.localLivePrivacy')}</p>
      </Alert>
          <Card>
            <CardHeader
              title={t('modules.sign-bridge.mySignsTitle')}
              description={t('modules.sign-bridge.mySignsHint')}
              icon={<Hand size={19} aria-hidden="true" className="text-purple-deep" />}
              actions={(
                <Button size="sm" variant="secondary" onClick={() => {
                  const opening = !customSignFormOpen
                  localSessionRef.current?.setTrainingMode(opening)
                  setCustomSignFormOpen(opening)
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
                    {(sign.handMode === undefined || sign.samples[0]?.[0]?.length === 66 || sign.handMode === 'one' && (
                      (sign.sampleHandSides?.filter((side) => side === 'left').length ?? 0) < MAX_CUSTOM_SIGN_SAMPLES ||
                      (sign.sampleHandSides?.filter((side) => side === 'right').length ?? 0) < MAX_CUSTOM_SIGN_SAMPLES
                    )) && (
                      <p className="mt-1 text-xs font-medium text-amber-800">{t('modules.sign-bridge.customSignLegacyHandHint')}</p>
                    )}
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => deleteCustomSign(sign.id)} aria-label={`${t('modules.sign-bridge.deleteCustomSign')}: ${sign.label}`}>
                    <Trash2 size={16} aria-hidden="true" />
                  </Button>
                </div>
              ))}
              {customSignFormOpen && (
                <div className="grid gap-4 rounded-xl border border-ink/10 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.9fr)]">
                  <aside className="space-y-2 lg:sticky lg:top-4 lg:self-start" aria-labelledby="sign-training-camera-title">
                    <h3 id="sign-training-camera-title" className="text-lg font-bold text-ink">
                      {t('modules.sign-bridge.trainingPreviewTitle')}
                    </h3>
                    <div className="relative grid aspect-video place-items-center overflow-hidden rounded-xl bg-black">
                      <video
                        ref={trainingPreviewRef}
                        className="h-full w-full object-contain"
                        muted
                        playsInline
                        aria-label={t('modules.sign-bridge.trainingPreviewTitle')}
                      />
                      {!cameraOn && (
                        <div className="absolute inset-0 grid place-items-center bg-surface p-4 text-center">
                          <p className="font-medium text-ink">{t('modules.sign-bridge.trainingPreviewOff')}</p>
                        </div>
                      )}
                    </div>
                  </aside>

                  <div className="space-y-3">
                  <TextInput
                    value={customSignLabel}
                    onChange={(event) => setCustomSignLabel(event.target.value)}
                    placeholder={t('modules.sign-bridge.customSignPlaceholder')}
                    aria-label={t('modules.sign-bridge.customSignName')}
                    maxLength={40}
                    disabled={capturingSample || trainingSamples.length > 0}
                  />
                  <Select
                    label={t('modules.sign-bridge.customSignModeLabel')}
                    value={trainingHandMode}
                    onChange={(event) => {
                      setTrainingHandMode(event.target.value as CustomSignHandMode)
                      setTestSignPassed(false)
                      setTestSignNotice(null)
                    }}
                    disabled={capturingSample || trainingSamples.length > 0}
                  >
                    <option value="one">{t('modules.sign-bridge.customSignOneHand')}</option>
                    <option value="both">{t('modules.sign-bridge.customSignBothHands')}</option>
                  </Select>
                  <p className="text-sm text-ink-soft">
                    {t(trainingHandMode === 'one' ? 'modules.sign-bridge.customSignOneHandHint' : 'modules.sign-bridge.customSignBothHandsHint')}
                  </p>
                  <p className="text-sm text-ink-soft">{t('modules.sign-bridge.customSignTrainingHint')}</p>
                  {trainingSamples.length < expectedSampleCount && (
                    <div className={cn(
                      'rounded-xl border-2 p-4',
                      currentPace === 'slower' && 'border-amber-500 bg-amber-50 text-amber-950',
                      currentPace === 'faster' && 'border-sky-600 bg-sky-50 text-sky-950',
                      currentPace === 'normal' && 'border-purple-deep bg-lavender-soft/40 text-ink',
                    )} role="status" aria-live="polite">
                      <p className="text-sm font-bold uppercase tracking-wide">
                        {t('modules.sign-bridge.customSignSamplePaceHint')} · {t(`modules.sign-bridge.customSignSide${currentTrainingHand.charAt(0).toUpperCase()}${currentTrainingHand.slice(1)}`)}
                      </p>
                      <p className="mt-1 text-2xl font-extrabold leading-tight sm:text-3xl">
                        {t(`modules.sign-bridge.customSignPace${currentPace.charAt(0).toUpperCase()}${currentPace.slice(1)}`)}
                      </p>
                    </div>
                  )}
                  <p className="text-sm font-semibold" aria-live="polite">
                    {t('modules.sign-bridge.sampleLabel')}: {trainingSamples.length}/{expectedSampleCount}
                    {trainingHandMode === 'one' && ` · ${t('modules.sign-bridge.customSignSideLeft')} ${leftSampleCount}/${MAX_CUSTOM_SIGN_SAMPLES} · ${t('modules.sign-bridge.customSignSideRight')} ${rightSampleCount}/${MAX_CUSTOM_SIGN_SAMPLES}`}
                  </p>
                  {trainingSamples.length > 0 && (
                    <div className="flex flex-wrap gap-2" aria-label={t('modules.sign-bridge.sampleLabel')}>
                      {trainingSamples.map(({ handSide }, index) => (
                        <div key={`sample-${index}`} className={cn('flex items-center gap-1 rounded-lg px-2 py-1 text-sm', sampleReview?.mostDifferentSample === index && !sampleReview.consistent ? 'bg-amber-100 text-amber-900' : 'bg-surface text-ink')}>
                          <span>{t('modules.sign-bridge.sampleLabel')} {index + 1} · {t(`modules.sign-bridge.customSignSide${handSide.charAt(0).toUpperCase()}${handSide.slice(1)}`)}</span>
                          <button
                            type="button"
                            onClick={() => removeTrainingSample(index)}
                            disabled={capturingSample}
                            aria-label={`${t('modules.sign-bridge.removeSample')} ${index + 1}`}
                            className="rounded px-1 font-bold hover:bg-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1"
                          >×</button>
                        </div>
                      ))}
                    </div>
                  )}
                  {sampleReview && (
                    <p className={cn('text-sm', sampleReview.consistent ? 'text-green-700' : 'text-amber-800')} role="status" aria-live="polite">
                      {t(sampleReview.consistent ? 'modules.sign-bridge.customSignSamplesConsistent' : 'modules.sign-bridge.customSignSamplesInconsistent')}
                      {!sampleReview.consistent && ` ${t('modules.sign-bridge.sampleLabel')} ${sampleReview.mostDifferentSample + 1} ${t('modules.sign-bridge.customSignSampleOutlierHint')}`}
                    </p>
                  )}
                  {trainingSamples.length === expectedSampleCount && sampleReview?.consistent && (
                    <div className="space-y-2 rounded-xl border border-purple-deep/20 bg-lavender-soft/25 p-3">
                      <p className="font-bold text-ink">{t('modules.sign-bridge.customSignTestTitle')}</p>
                      <p className="text-sm text-ink-soft">{t('modules.sign-bridge.customSignTestHint')}</p>
                      {localSessionActive ? (
                        <Button size="sm" variant="secondary" onClick={() => void testCustomSign()} disabled={capturingSample}>
                          <Hand size={16} aria-hidden="true" />
                          {t(testSignPassed ? 'modules.sign-bridge.customSignTestAgain' : 'modules.sign-bridge.customSignTestButton')}
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => void startLocalLive()} disabled={liveState === 'loading'}>
                          <Hand size={16} aria-hidden="true" />
                          {t('modules.sign-bridge.startLiveForTraining')}
                        </Button>
                      )}
                      {testSignNotice && <p className={cn('text-sm', testSignPassed ? 'text-green-700' : 'text-amber-800')} role="status" aria-live="polite">{testSignNotice}</p>}
                    </div>
                  )}
                  {capturingSample && sampleProgress && (
                    <p className="text-sm text-ink-soft" role="status" aria-live="polite">
                      {t(testingSign ? 'modules.sign-bridge.customSignRecordingTest' : 'modules.sign-bridge.recordingSignSample')} {((sampleProgress.elapsedMs / 1000)).toFixed(1)}s · {sampleProgress.detectedFrames} {t('modules.sign-bridge.customSignHandFrames')} · {t(sampleProgress.handDetected ? 'modules.sign-bridge.customSignRequiredHandDetected' : 'modules.sign-bridge.customSignRequiredHandMissing')}
                    </p>
                  )}
                  {liveState === 'idle' ? (
                    <Button size="sm" onClick={() => void startLocalLive()}>
                      <Hand size={16} aria-hidden="true" />
                      {t('modules.sign-bridge.startLiveForTraining')}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => void recordCustomSignSample()} disabled={!localSessionActive || capturingSample || trainingSamples.length >= expectedSampleCount}>
                      <Circle size={14} className={capturingSample ? 'fill-red-500 text-red-500' : undefined} aria-hidden="true" />
                      {capturingSample ? t('modules.sign-bridge.recordingSignSample') : t('modules.sign-bridge.recordSignSample')}
                    </Button>
                  )}
                  {trainingSamples.length === expectedSampleCount && (
                    <Button size="sm" variant="secondary" onClick={saveCustomSign} disabled={!sampleReview?.consistent || !testSignPassed}>
                      {t('modules.sign-bridge.saveCustomSign')}
                    </Button>
                  )}
                  {trainingSamples.length > 0 && (
                    <Button size="sm" variant="secondary" onClick={() => {
                      setTrainingSamples([])
                      setTestSignPassed(false)
                      setTestSignNotice(null)
                    }} disabled={capturingSample}>
                      {t('modules.sign-bridge.clearSamples')}
                    </Button>
                  )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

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
                state={liveState === 'listening' || liveState === 'waiting' ? 'on' : 'off'}
                pulse={liveState === 'listening'}
              >
                {liveState === 'loading'
                  ? t('modules.sign-bridge.localLoading')
                  : liveState === 'training'
                    ? t('modules.sign-bridge.localTrainingPaused')
                    : liveState === 'listening'
                    ? t('modules.sign-bridge.localListening')
                    : liveState === 'waiting'
                      ? t('modules.sign-bridge.localWaitingForMovement')
                      : t('modules.sign-bridge.localReady')}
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
              className={cn('h-full w-full object-cover', (!cameraOn || customSignFormOpen) && 'opacity-0')}
              muted
              playsInline
              aria-label={t('modules.sign-bridge.cameraSection')}
            />
            {customSignFormOpen && cameraOn && (
              <div className="absolute inset-0 grid place-items-center p-6 text-center text-ink-soft">
                {t('modules.sign-bridge.trainingPreviewInPanel')}
              </div>
            )}
            {!cameraOn && !customSignFormOpen && (
              <div className="absolute inset-0 grid place-items-center p-6">
                <EmptyState icon={<CameraOff size={28} aria-hidden="true" />} title={t('modules.sign-bridge.cameraOff')} />
              </div>
            )}
            {liveState !== 'idle' && !customSignFormOpen && (
              <div className="absolute top-3 right-3 flex items-center gap-2 rounded-lg bg-black/60 px-3 py-1.5 text-sm text-white" role="status">
                {liveState === 'waiting' ? (
                  <Hand size={15} aria-hidden="true" />
                ) : (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                )}
                {t(
                  liveState === 'loading'
                    ? 'modules.sign-bridge.localLoading'
                    : liveState === 'waiting'
                      ? 'modules.sign-bridge.localWaitingForMovement'
                      : 'modules.sign-bridge.localListening',
                )}
              </div>
            )}
          </div>

          <Alert tone="warning" className="mt-4">
            <p>{t('modules.sign-bridge.recognitionHoldHint')}</p>
            <p className="mt-1 text-sm">{t('modules.sign-bridge.recognitionConfidenceHint')}</p>
          </Alert>

          <div className="mt-4 flex flex-wrap gap-3">
            {liveState === 'idle' && (
              <Button size="lg" onClick={() => void startLocalLive()}>
                <Hand size={18} aria-hidden="true" />
                {t('modules.sign-bridge.startLocalLive')}
              </Button>
            )}
            {liveState !== 'idle' && (
              <Button size="lg" variant="danger" onClick={stopLocalLive}>
                <Square size={18} aria-hidden="true" />
                {t('modules.sign-bridge.stopLocalLive')}
              </Button>
            )}
            {latestLocalLabel && (
              <p className="self-center text-sm text-ink-soft" aria-live="polite">
                {t('modules.sign-bridge.latestGuess')}: <strong>{latestLocalLabel}</strong>
              </p>
            )}
            {cameraOn ? (
              <>
                <Button size="lg" variant="secondary" onClick={stop} disabled={liveState !== 'idle'}>
                  <CameraOff size={18} aria-hidden="true" />
                  {t('modules.sign-bridge.cameraOff')}
                </Button>
                <Button size="lg" variant="secondary" onClick={() => void flipCameraAndSyncPreview()} disabled={liveState !== 'idle'}>
                  <Camera size={18} aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">{t('modules.sign-bridge.flipCamera')}</span>
                </Button>
              </>
            ) : (
              liveState === 'idle' && (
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

            {/* Message translation */}
              <div className="w-full mt-2 rounded-2xl border border-lavender-soft bg-lavender-soft/25 p-4">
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
                {translating && <p className="mt-2 text-sm text-ink-soft">{t('common.loading')}</p>}
                {translation && (
                  <div className="mt-3 rounded-xl bg-white p-4">
                    <p className="text-xs font-bold text-ink-soft uppercase mb-1">{t('modules.sign-bridge.translatedLabel')}</p>
                    <p className="text-lg text-ink leading-relaxed">{translation.text}</p>
                  </div>
                )}
              </div>
          </div>
          {shareError && (
            <div className="mt-3">
              <Alert tone="error">{shareError}</Alert>
            </div>
          )}

        </CardContent>
      </Card>

      <p className="text-sm text-ink-soft">{t('modules.sign-bridge.privacy')}</p>
    </div>
  )
}
