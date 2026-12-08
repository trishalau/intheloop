import { useRef, useState, type DragEvent } from 'react'
import { FileAudio, Languages, UploadCloud, Volume2, X } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { getModule } from '@/config/modules'
import { useActivity } from '@/hooks/useActivity'
import { api } from '@/services/api'
import textToSpeechService from '@/services/textToSpeechService'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Input'
import { EmptyState, Alert } from '@/components/ui/Feedback'
import { CopyButton } from '@/components/shared/CopyButton'
import { cn, copyToClipboard } from '@/utils/helpers'
import type { LanguageCode } from '@/types'

const MAX_SIZE_BYTES = 4 * 1024 * 1024
const ACCEPTED_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/ogg', 'audio/webm', 'audio/aac', 'audio/opus', 'video/webm']
const ACCEPTED_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.ogg', '.opus', '.webm', '.aac', '.mp4']

interface AnalysisResult {
  insufficient?: boolean
  summary?: string | null
  purpose?: string | null
  key_points?: string[]
  dates_and_times?: string[]
  locations?: string[]
  requests?: string[]
  action_items?: string[]
  questions?: string[]
  suggested_replies?: { short?: string | null; friendly?: string | null; formal?: string | null }
}

interface ProcessResult {
  transcript: string
  language: string
  analysis: AnalysisResult | null
  analysisError: string | null
}

function isValidAudioFile(file: File): boolean {
  if (file.type && ACCEPTED_TYPES.includes(file.type)) return true
  const name = file.name.toLowerCase()
  return ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const LANGUAGE_LABELS: Record<string, string> = { en: 'English', ms: 'Bahasa Melayu', zh: 'Mandarin' }

export default function VoiceBridge() {
  const { t, setLanguage } = useI18n()
  const { settings } = useSettings()
  const mod = getModule('voice-bridge')
  const { record } = useActivity()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const objectUrlRef = useRef<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [analysing, setAnalysing] = useState(false)
  const [result, setResult] = useState<ProcessResult | null>(null)
  const [replyDraft, setReplyDraft] = useState('')
  const [translation, setTranslation] = useState<{ language: string; text: string } | null>(null)
  const [translating, setTranslating] = useState(false)

  const acceptFile = (incoming: File) => {
    if (!isValidAudioFile(incoming)) {
      setError(t('modules.voice-bridge.invalidType'))
      return
    }
    if (incoming.size > MAX_SIZE_BYTES) {
      setError(t('modules.voice-bridge.invalidSize'))
      return
    }
    setError(null)
    setResult(null)
    setReplyDraft('')
    setTranslation(null)
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    objectUrlRef.current = URL.createObjectURL(incoming)
    setFile(incoming)
  }

  const clearFile = () => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    objectUrlRef.current = null
    setFile(null)
    setResult(null)
    setError(null)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const dropped = e.dataTransfer.files?.[0]
    if (dropped) acceptFile(dropped)
  }

  const analyseTranscript = async (transcript: string) => {
    if (!transcript.trim()) return
    setAnalysing(true)
    try {
      const res = await api.post<{ analysis: AnalysisResult }>('/api/voice-messages/analyse', {
        transcript,
        outputLanguage: settings.language,
      }, undefined, 35_000)
      setResult((current) => current?.transcript === transcript
        ? { ...current, analysis: res.analysis, analysisError: null }
        : current)
    } catch {
      setResult((current) => current?.transcript === transcript
        ? { ...current, analysisError: 'analysis-failed' }
        : current)
    } finally {
      setAnalysing(false)
    }
  }

  const processMessage = async () => {
    if (!file) return
    setProcessing(true)
    setError(null)
    setResult(null)
    try {
      const processed = await api.uploadFile<ProcessResult>(
        '/api/voice-messages/process', file, undefined, file.name, 42_000, { analyse: 'false' },
      )
      setResult(processed)
      if (processed.transcript) {
        record({
          moduleId: 'voice-bridge',
          activityType: 'voice-message-processed',
          title: 'Voice message transcribed',
          description: `${LANGUAGE_LABELS[processed.language] ?? processed.language}: ${processed.transcript.slice(0, 80)}${processed.transcript.length > 80 ? '…' : ''}`,
        })
      }
      void analyseTranscript(processed.transcript)
    } catch (err) {
      const failure = err as { status?: number; message?: string }
      if (failure.status === 503) setError(t('modules.talk-together.aiUnavailable'))
      else if (failure.status === 413) setError(t('modules.voice-bridge.invalidSize'))
      else setError(failure.message || t('modules.voice-bridge.processFailed'))
    } finally {
      setProcessing(false)
    }
  }

  const speak = (text: string) => {
    if (!text.trim()) return
    void textToSpeechService
      .speak(text, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
  }

  const translate = async (language: LanguageCode) => {
    if (!result?.transcript) return
    // The chosen translation language is also the app's display language.
    // I18nProvider applies it across every page, including ClearVisit.
    setLanguage(language)
    setTranslating(true)
    try {
      const res = await api.post<{ translations: string[] }>('/api/translate', {
        texts: [result.transcript],
        outputLanguage: language,
      })
      setTranslation({ language, text: res.translations[0] ?? '' })
    } catch {
      setError(t('modules.voice-bridge.processFailed'))
    } finally {
      setTranslating(false)
    }
  }

  const analysis = result?.analysis
  const replies: { short?: string | null; friendly?: string | null; formal?: string | null } = analysis?.suggested_replies ?? {}

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.voice-bridge.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.voice-bridge.description')}</p>
        </div>
      </div>

      {/* Upload */}
      <Card>
        <CardHeader title={t('modules.voice-bridge.uploadTitle')} description={t('modules.voice-bridge.uploadHint')} />
        <CardContent>
          <div
            role="button"
            tabIndex={0}
            aria-label={t('modules.voice-bridge.browse')}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click()
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={cn(
              'flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-10 text-center cursor-pointer transition-colors',
              dragOver ? 'border-purple-deep bg-pink-soft/30' : 'border-ink/20 bg-surface/50 hover:border-purple-deep',
            )}
          >
            <UploadCloud size={36} aria-hidden="true" className="text-purple-deep" />
            <p className="font-semibold text-ink">{t('modules.voice-bridge.uploadTitle')}</p>
            <p className="text-sm text-ink-soft">{t('modules.voice-bridge.uploadHint')}</p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.webm,.aac"
            className="sr-only"
            aria-label={t('modules.voice-bridge.browse')}
            onChange={(e) => {
              const selected = e.target.files?.[0]
              if (selected) acceptFile(selected)
              e.target.value = ''
            }}
          />

          {error && (
            <div className="mt-4">
              <Alert tone="error">{error}</Alert>
            </div>
          )}

          {file && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-surface p-4">
              <FileAudio size={24} aria-hidden="true" className="text-purple-deep shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink truncate">{file.name}</p>
                <p className="text-sm text-ink-soft">{formatBytes(file.size)}</p>
              </div>
              {objectUrlRef.current && <audio controls src={objectUrlRef.current} className="max-w-full" aria-label={t('modules.voice-bridge.preview')} />}
              <Button variant="secondary" onClick={clearFile} disabled={processing}>
                <X size={18} aria-hidden="true" />
                {t('common.clear')}
              </Button>
            </div>
          )}

          <div className="mt-4">
            <Button size="lg" onClick={() => void processMessage()} disabled={!file || processing}>
              {processing ? t('modules.voice-bridge.processing') : t('modules.voice-bridge.process')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {(processing || analysing) && (
        <Card>
          <CardContent>
            <p className="text-ink-soft" aria-live="polite">
              {analysing && !processing ? t('modules.voice-bridge.analysisLoading') : t('modules.voice-bridge.processingHint')}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Transcription */}
      {result && (
        <Card>
          <CardHeader
            title={t('modules.voice-bridge.transcription')}
            actions={
              <div className="flex items-center gap-2">
                {result.language !== 'unknown' && (
                  <span className="rounded-full bg-pink-soft/60 px-3 py-1.5 text-sm font-semibold text-ink">
                    {LANGUAGE_LABELS[result.language] ?? result.language}
                  </span>
                )}
                <CopyButton text={result.transcript} label={t('common.copy')} />
              </div>
            }
          />
          <CardContent>
            {result.transcript ? (
              <p className="text-lg text-ink leading-relaxed whitespace-pre-wrap">{result.transcript}</p>
            ) : (
              <EmptyState title={t('modules.voice-bridge.noSpeech')} />
            )}
          </CardContent>
        </Card>
      )}

      {/* Translation */}
      {result?.transcript && (
        <Card>
          <CardHeader title={t('modules.voice-bridge.translation')} icon={<Languages size={20} aria-hidden="true" className="text-purple-deep" />} />
          <CardContent>
            <div className="flex flex-wrap gap-2.5">
              {(['en', 'ms', 'zh'] as const).map((lang) => (
                <Button key={lang} variant="secondary" size="sm" onClick={() => void translate(lang)} disabled={translating}>
                  {LANGUAGE_LABELS[lang]}
                </Button>
              ))}
            </div>
            {translation && (
              <div className="mt-3 rounded-xl bg-surface p-4">
                <p className="text-xs font-bold text-ink-soft uppercase mb-1">{t('modules.voice-bridge.translatedLabel')}</p>
                <p className="text-lg text-ink leading-relaxed">{translation.text}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Analysis */}
      {result && analysis && !analysis.insufficient && (
        <>
          {(analysis.purpose || analysis.summary) && (
            <Card>
              <CardHeader title={t('modules.voice-bridge.quickSummary')} />
              <CardContent>
                {analysis.purpose && (
                  <p className="text-sm font-bold text-purple-deep uppercase mb-1.5">{analysis.purpose}</p>
                )}
                {analysis.summary && <p className="text-lg text-ink leading-relaxed">{analysis.summary}</p>}
                {analysis.key_points && analysis.key_points.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {analysis.key_points.map((point, i) => (
                      <li key={i} className="text-ink-soft flex gap-2">
                        <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 rounded-full bg-purple-deep shrink-0" />
                        {point}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          {(analysis.dates_and_times?.length || analysis.locations?.length || analysis.requests?.length || analysis.action_items?.length || analysis.questions?.length) && (
            <Card>
              <CardHeader title={t('modules.voice-bridge.actionItems')} />
              <CardContent>
                <div className="grid gap-4 sm:grid-cols-2">
                  {([
                    ['dates_and_times', 'datesAndTimes'],
                    ['locations', 'locations'],
                    ['requests', 'requests'],
                    ['action_items', 'actionItems'],
                    ['questions', 'questions'],
                  ] as const).map(([key, labelKey]) => {
                    const items = analysis[key as keyof AnalysisResult] as string[] | undefined
                    if (!items || items.length === 0) return null
                    return (
                      <div key={key}>
                        <p className="font-bold text-ink mb-1.5">{t(`modules.voice-bridge.${labelKey}`)}</p>
                        <ul className="space-y-1">
                          {items.map((item, i) => (
                            <li key={i} className="text-ink-soft flex gap-2">
                              <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 rounded-full bg-purple-deep shrink-0" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
      {result && result.analysisError && (
        <Alert tone="warning">{t('modules.voice-bridge.analysisFailed')}</Alert>
      )}

      {/* Suggested replies */}
      {result?.transcript && (replies.short || replies.friendly || replies.formal) && (
        <Card>
          <CardHeader title={t('modules.voice-bridge.replies')} description={t('modules.voice-bridge.repliesHint')} />
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-3">
              {(['short', 'friendly', 'formal'] as const).map((kind) => {
                const reply = replies[kind]
                if (!reply) return null
                return (
                  <div key={kind} className="rounded-2xl border border-ink/10 bg-surface/50 p-4">
                    <p className="text-xs font-bold text-ink-soft uppercase mb-1.5">{t(`modules.voice-bridge.replyKinds.${kind}`)}</p>
                    <p className="text-ink leading-relaxed">{reply}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setReplyDraft(reply)}>
                        {t('modules.voice-bridge.useReply')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => speak(reply)} aria-label={`${t('common.speak')}: ${reply}`}>
                        <Volume2 size={16} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Editable reply */}
            <div className="mt-4">
              <TextArea
                rows={2}
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                placeholder={t('modules.voice-bridge.replyPlaceholder')}
                aria-label={t('modules.voice-bridge.replies')}
              />
              <div className="mt-3 flex flex-wrap gap-3">
                <Button onClick={() => speak(replyDraft)} disabled={!replyDraft.trim()}>
                  <Volume2 size={18} aria-hidden="true" />
                  {t('common.speak')}
                </Button>
                <Button variant="secondary" onClick={async () => void copyToClipboard(replyDraft)} disabled={!replyDraft.trim()}>
                  {t('common.copy')}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
