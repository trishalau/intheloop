import { useRef, useState } from 'react'
import { Camera, CameraOff, Link2, Mic, MessageSquare, Play, Send, Square, Video } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { useCamera } from '@/hooks/useCamera'
import { useActivity } from '@/hooks/useActivity'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PhaseNotice, EmptyState } from '@/components/ui/Feedback'
import { StatusPill } from '@/components/shared/StatusPill'
import { TextInput } from '@/components/ui/Input'
import { CopyButton } from '@/components/shared/CopyButton'
import { cn } from '@/utils/helpers'

type Mode = 'video-call' | 'sign-to-text'

interface ChatMessage {
  id: string
  from: 'you'
  text: string
  time: string
}

function VideoCallMode() {
  const { t } = useI18n()
  const { cameraState, start, stop, flip, attach } = useCamera()
  const { record } = useActivity()
  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const [roomLink, setRoomLink] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [chat, setChat] = useState<ChatMessage[]>([])
  const [chatDraft, setChatDraft] = useState('')
  const cameraOn = cameraState === 'active'

  const handleCreateCall = () => {
    // Generate a shareable-looking room id locally. The actual video
    // infrastructure arrives in Phase 4; no call is connected.
    const code = Math.random().toString(36).slice(2, 8).toUpperCase()
    const link = `${window.location.origin}/call/${code}`
    setRoomLink(link)
    record({
      moduleId: 'sign-bridge',
      activityType: 'call-link-created',
      title: 'Call link created',
      description: `Room code ${code} — video calling arrives in Phase 4.`,
    })
  }

  const sendChat = () => {
    const text = chatDraft.trim()
    if (!text) return
    setChat((prev) => [
      ...prev,
      { id: `${Date.now()}`, from: 'you', text, time: new Date().toLocaleTimeString() },
    ])
    setChatDraft('')
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader title={t('modules.sign-bridge.createCall')} icon={<Video size={22} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          <div className="flex flex-wrap gap-3">
            <Button onClick={handleCreateCall}>
              <Video size={18} aria-hidden="true" />
              {t('modules.sign-bridge.createCall')}
            </Button>
            <div className="flex items-stretch gap-2 flex-1 min-w-56">
              <TextInput
                placeholder={t('modules.sign-bridge.joinPlaceholder')}
                aria-label={t('modules.sign-bridge.joinCall')}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
              />
              <Button variant="secondary" disabled title={t('modules.sign-bridge.phase4Notice')}>
                {t('modules.sign-bridge.joinCall')}
              </Button>
            </div>
          </div>
          {roomLink && (
            <div className="mt-4 flex items-center gap-3 rounded-xl bg-surface p-3">
              <Link2 size={18} aria-hidden="true" className="text-purple-deep shrink-0" />
              <p className="min-w-0 flex-1 truncate font-medium text-ink" aria-label={`${t('modules.sign-bridge.roomLink')}: ${roomLink}`}>
                {roomLink}
              </p>
              <CopyButton text={roomLink} label={`${t('common.copy')} link`} />
            </div>
          )}
          <p className="mt-3 text-sm text-ink-soft">{t('modules.sign-bridge.roomLinkEmpty')}</p>
        </CardContent>
      </Card>

      {/* Video area */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t('modules.sign-bridge.localPreview')}
            actions={<StatusPill state={cameraOn ? 'on' : cameraState === 'denied' ? 'error' : 'off'}>{cameraOn ? t('modules.sign-bridge.cameraOn') : t('modules.sign-bridge.cameraOff')}</StatusPill>}
          />
          <CardContent>
            <div className="relative aspect-video rounded-2xl overflow-hidden bg-surface grid place-items-center">
              <video
                ref={(el) => {
                  localVideoRef.current = el
                  attach(el)
                }}
                className={cn('h-full w-full object-cover', !cameraOn && 'opacity-0')}
                muted
                playsInline
                aria-label={t('modules.sign-bridge.localPreview')}
              />
              {!cameraOn && (
                <div className="absolute inset-0 grid place-items-center">
                  <EmptyState icon={<CameraOff size={28} aria-hidden="true" />} title={t('modules.sign-bridge.cameraOff')}>
                    {t('modules.sign-bridge.phase4Notice')}
                  </EmptyState>
                </div>
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button
                variant={cameraOn ? 'secondary' : 'primary'}
                onClick={() => (cameraOn ? stop() : void start())}
                aria-pressed={cameraOn}
              >
                {cameraOn ? <CameraOff size={18} aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}
                {cameraOn ? t('modules.sign-bridge.cameraOff') : t('modules.sign-bridge.cameraOn')}
              </Button>
              <Button variant="secondary" onClick={() => void flip()} disabled={!cameraOn} aria-label="Switch camera">
                <Camera size={18} aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Flip</span>
              </Button>
              <Button variant="secondary" disabled title={t('modules.sign-bridge.phase4Notice')}>
                <Mic size={18} aria-hidden="true" />
                {t('modules.sign-bridge.micOn')}
              </Button>
              <Button variant="danger" disabled title={t('modules.sign-bridge.phase4Notice')}>
                <Square size={18} aria-hidden="true" />
                {t('modules.sign-bridge.endCall')}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title={t('modules.sign-bridge.remotePreview')} />
          <CardContent>
            <div className="aspect-video rounded-2xl bg-surface grid place-items-center">
              <EmptyState icon={<Video size={28} aria-hidden="true" />} title={t('modules.sign-bridge.remoteEmpty')}>
                {t('modules.sign-bridge.phase4Notice')}
              </EmptyState>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Captions + chat */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('modules.sign-bridge.signCaptions')} />
          <CardContent>
            <EmptyState title={t('modules.sign-bridge.phase4Notice')} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.sign-bridge.speechCaptions')} />
          <CardContent>
            <EmptyState title={t('modules.sign-bridge.phase4Notice')} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader title={t('modules.sign-bridge.chat')} icon={<MessageSquare size={20} aria-hidden="true" className="text-purple-deep" />} />
        <CardContent>
          {chat.length === 0 ? (
            <EmptyState title={t('modules.sign-bridge.chatEmpty')} />
          ) : (
            <ul className="flex flex-col gap-2 max-h-60 overflow-y-auto" aria-live="polite">
              {chat.map((msg) => (
                <li key={msg.id} className="self-end max-w-[80%] rounded-2xl rounded-br-md bg-purple-deep text-white px-4 py-2.5">
                  <p className="font-medium">{msg.text}</p>
                  <p className="text-xs opacity-70 mt-0.5">{msg.time}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex items-stretch gap-2">
            <TextInput
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') sendChat()
              }}
              placeholder={t('modules.sign-bridge.chatPlaceholder')}
              aria-label={t('modules.sign-bridge.chat')}
            />
            <Button onClick={sendChat} disabled={!chatDraft.trim()} aria-label={t('modules.sign-bridge.chat')}>
              <Send size={18} aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function SignToTextMode() {
  const { t } = useI18n()
  const { cameraState, start, stop, attach } = useCamera()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const cameraOn = cameraState === 'active'
  const [correction, setCorrection] = useState('')

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title={t('modules.sign-bridge.startRecognition')}
          actions={<StatusPill state={cameraOn ? 'on' : cameraState === 'denied' ? 'error' : 'off'}>{t('modules.sign-bridge.recognitionStatus')}</StatusPill>}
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
              aria-label={t('modules.sign-bridge.signToText')}
            />
            {!cameraOn && (
              <div className="absolute inset-0 grid place-items-center">
                <EmptyState icon={<CameraOff size={28} aria-hidden="true" />} title={t('modules.sign-bridge.cameraOff')}>
                  {t('modules.sign-bridge.phase4Notice')}
                </EmptyState>
              </div>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={() => (cameraOn ? stop() : void start())}>
              <Camera size={18} aria-hidden="true" />
              {cameraOn ? t('modules.sign-bridge.cameraOff') : t('modules.sign-bridge.cameraOn')}
            </Button>
            <Button variant="secondary" disabled title={t('modules.sign-bridge.phase4Notice')}>
              <Play size={18} aria-hidden="true" />
              {t('modules.sign-bridge.startRecognition')}
            </Button>
            <Button variant="danger" disabled title={t('modules.sign-bridge.phase4Notice')}>
              <Square size={18} aria-hidden="true" />
              {t('modules.sign-bridge.stopRecognition')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('modules.sign-bridge.recognized')} />
          <CardContent>
            <EmptyState title={t('modules.sign-bridge.recognizedEmpty')} />
            <p className="mt-3 text-sm text-ink-soft">{t('modules.sign-bridge.confidence')}: —</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={t('modules.sign-bridge.vocabulary')} />
          <CardContent>
            <EmptyState title={t('modules.sign-bridge.vocabularyEmpty')} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader title={t('modules.sign-bridge.correction')} />
        <CardContent>
          <div className="flex items-stretch gap-2">
            <TextInput
              value={correction}
              onChange={(e) => setCorrection(e.target.value)}
              placeholder={t('modules.sign-bridge.correctionPlaceholder')}
              aria-label={t('modules.sign-bridge.correction')}
            />
            <CopyButton text={correction} />
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default function SignBridge() {
  const { t } = useI18n()
  const mod = getModule('sign-bridge')
  const [mode, setMode] = useState<Mode>('video-call')

  return (
    <div className="flex flex-col gap-6">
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
        <p>{t('modules.sign-bridge.consent')}</p>
      </PhaseNotice>

      {/* Mode switch */}
      <div role="tablist" aria-label={t('modules.sign-bridge.name')} className="flex gap-2.5">
        <button
          role="tab"
          aria-selected={mode === 'video-call'}
          onClick={() => setMode('video-call')}
          className={cn(
            'flex-1 rounded-2xl px-4 py-3.5 font-bold tap-target transition-colors border-2',
            mode === 'video-call'
              ? 'bg-mint-soft border-purple-deep text-ink'
              : 'bg-surface border-transparent text-ink-soft hover:text-ink',
          )}
        >
          <Video size={20} className="inline mr-2" aria-hidden="true" />
          {t('modules.sign-bridge.videoCall')}
        </button>
        <button
          role="tab"
          aria-selected={mode === 'sign-to-text'}
          onClick={() => setMode('sign-to-text')}
          className={cn(
            'flex-1 rounded-2xl px-4 py-3.5 font-bold tap-target transition-colors border-2',
            mode === 'sign-to-text'
              ? 'bg-mint-soft border-purple-deep text-ink'
              : 'bg-surface border-transparent text-ink-soft hover:text-ink',
          )}
        >
          <Mic size={20} className="inline mr-2" aria-hidden="true" />
          {t('modules.sign-bridge.signToText')}
        </button>
      </div>

      {mode === 'video-call' ? <VideoCallMode /> : <SignToTextMode />}
    </div>
  )
}
