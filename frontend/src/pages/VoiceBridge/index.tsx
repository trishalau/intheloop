import { useRef, useState, type DragEvent } from 'react'
import { FileAudio, UploadCloud } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PhaseNotice, EmptyState, Alert } from '@/components/ui/Feedback'
import { cn } from '@/utils/helpers'

const MAX_SIZE_BYTES = 20 * 1024 * 1024
const ACCEPTED_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/ogg', 'audio/webm', 'audio/aac']
const ACCEPTED_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.ogg', '.webm', '.aac']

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

export default function VoiceBridge() {
  const { t } = useI18n()
  const mod = getModule('voice-bridge')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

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
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    setFile(incoming)
    setObjectUrl(URL.createObjectURL(incoming))
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const dropped = e.dataTransfer.files?.[0]
    if (dropped) acceptFile(dropped)
  }

  const clearFile = () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    setFile(null)
    setObjectUrl(null)
    setError(null)
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.voice-bridge.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.voice-bridge.description')}</p>
        </div>
      </div>

      <PhaseNotice phase={t('modules.voice-bridge.phase5Notice')} />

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
              dragOver ? 'border-purple-deep bg-lavender-soft/40' : 'border-ink/20 bg-surface/50 hover:border-purple-deep',
            )}
          >
            <UploadCloud size={36} aria-hidden="true" className="text-purple-deep" />
            <p className="font-semibold text-ink">{t('modules.voice-bridge.uploadTitle')}</p>
            <p className="text-sm text-ink-soft">{t('modules.voice-bridge.uploadHint')}</p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac"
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
              {objectUrl && (
                <audio ref={audioRef} controls src={objectUrl} className="max-w-full" aria-label={t('modules.voice-bridge.preview')} />
              )}
              <Button variant="secondary" onClick={clearFile}>
                {t('common.clear')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Result panels */}
      <div className="grid gap-4 lg:grid-cols-2">
        {(
          [
            ['transcription', 'transcriptionEmpty'],
            ['translation', 'translationEmpty'],
            ['summary', 'summaryEmpty'],
            ['important', 'importantEmpty'],
            ['replies', 'repliesEmpty'],
          ] as const
        ).map(([titleKey, emptyKey]) => (
          <Card key={titleKey}>
            <CardHeader title={t(`modules.voice-bridge.${titleKey}`)} />
            <CardContent>
              <EmptyState title={t(`modules.voice-bridge.${emptyKey}`)} />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
