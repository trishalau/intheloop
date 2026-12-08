import { useEffect, useRef, useState } from 'react'
import { Send, Sparkles, Trash2, Volume2 } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { useSettings } from '@/contexts/SettingsContext'
import { useActivity } from '@/hooks/useActivity'
import { api } from '@/services/api'
import textToSpeechService from '@/services/textToSpeechService'
import { CopyButton } from '@/components/shared/CopyButton'
import { Card, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Alert, EmptyState } from '@/components/ui/Feedback'
import { cn, formatTimestamp } from '@/utils/helpers'

interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
  timestamp: string
}

export default function Assistant() {
  const { t, language } = useI18n()
  const { settings } = useSettings()
  const { records } = useActivity()
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aiAvailable, setAiAvailable] = useState(false)
  const chatRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    void api
      .capabilities()
      .then((caps) => setAiAvailable(caps.gemini === true))
      .catch(() => setAiAvailable(false))
  }, [])

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight
  }, [turns, loading])

  const send = async (message?: string) => {
    const text = (message ?? draft).trim()
    if (!text || loading) return
    setDraft('')
    setError(null)
    const history = turns.slice(-10).map((turn) => ({ role: turn.role, content: turn.content }))
    setTurns((prev) => [...prev, { role: 'user', content: text, timestamp: new Date().toISOString() }])
    setLoading(true)
    try {
      // Context: recent activity records (bounded, untrusted data).
      const context = records.slice(0, 10).map((r) => ({
        module: r.moduleId,
        title: r.title,
        description: r.description,
        timestamp: r.timestamp,
      }))
      const result = await api.post<{ answer: string }>('/api/assistant/chat', {
        message: text,
        language: settings.language,
        context,
        conversation_history: history,
      })
      setTurns((prev) => [...prev, { role: 'assistant', content: result.answer, timestamp: new Date().toISOString() }])
    } catch (err) {
      const status = (err as { status?: number }).status
      if (status === 503) setError(t('modules.assistant.unavailable'))
      else if (status === 429) setError(t('modules.assistant.rateLimited'))
      else setError(t('modules.assistant.failed'))
    } finally {
      setLoading(false)
    }
  }

  const speak = (text: string) => {
    void textToSpeechService
      .speak(text, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
  }

  const suggestions = [
    t('modules.assistant.suggestions.soundsToday'),
    t('modules.assistant.suggestions.missed'),
    t('modules.assistant.suggestions.appointment'),
    t('modules.assistant.suggestions.writeMessage'),
    t('modules.assistant.suggestions.translate'),
    t('modules.assistant.suggestions.signbridge'),
  ]

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className="grid place-items-center w-14 h-14 rounded-2xl shrink-0 bg-lavender-soft">
          <Sparkles size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.assistant.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.assistant.description')}</p>
        </div>
      </div>

      {!aiAvailable && <Alert tone="warning">{t('modules.assistant.unavailable')}</Alert>}

      {/* Chat */}
      <Card>
        <CardContent>
          <div
            ref={chatRef}
            className="h-[50vh] overflow-y-auto flex flex-col gap-3 pr-2"
            aria-live="polite"
            aria-label={t('modules.assistant.name')}
          >
            {turns.length === 0 && !loading && (
              <div className="grid place-items-center h-full">
                <EmptyState icon={<Sparkles size={28} aria-hidden="true" />} title={t('modules.assistant.welcome')}>
                  {t('modules.assistant.welcomeHint')}
                </EmptyState>
              </div>
            )}
            {turns.map((turn, i) => {
              const isUser = turn.role === 'user'
              return (
                <div
                  key={i}
                  className={cn(
                    'max-w-[85%] rounded-2xl px-4 py-3',
                    isUser ? 'self-end bg-purple-deep text-white' : 'self-start bg-surface border border-ink/10',
                  )}
                >
                  <p className={cn('text-lg leading-relaxed whitespace-pre-wrap', isUser ? 'text-white' : 'text-ink')}>{turn.content}</p>
                  <div className={cn('mt-2 flex items-center gap-2', isUser ? 'justify-end' : 'justify-start')}>
                    <p className={cn('text-xs', isUser ? 'text-white/70' : 'text-ink-soft')}>{formatTimestamp(turn.timestamp, language)}</p>
                    {!isUser && (
                      <>
                        <button
                          type="button"
                          onClick={() => speak(turn.content)}
                          aria-label={t('common.speak')}
                          className="grid place-items-center w-8 h-8 rounded-lg text-ink-soft hover:bg-white transition-colors"
                        >
                          <Volume2 size={14} aria-hidden="true" />
                        </button>
                        <CopyButton text={turn.content} className="!px-2 !py-1 !text-xs" />
                      </>
                    )}
                  </div>
                </div>
              )
            })}
            {loading && (
              <div className="self-start rounded-2xl bg-surface/60 border border-dashed border-ink/15 px-4 py-3">
                <p className="text-lg text-ink-soft italic">{t('modules.assistant.thinking')}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Input */}
      <Card>
        <CardContent>
          {turns.length === 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {suggestions.map((s) => (
                <Button key={s} variant="secondary" size="sm" onClick={() => void send(s)} disabled={!aiAvailable || loading}>
                  {s}
                </Button>
              ))}
            </div>
          )}
          <div className="flex items-stretch gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void send()
              }}
              placeholder={t('modules.assistant.inputPlaceholder')}
              aria-label={t('modules.assistant.name')}
              disabled={!aiAvailable}
              className="flex-1 rounded-xl border border-ink/15 bg-white px-4 py-3 text-lg text-ink placeholder:text-ink-soft/70 focus:border-purple-deep transition-colors"
            />
            <Button onClick={() => void send()} disabled={!draft.trim() || loading || !aiAvailable}>
              <Send size={18} aria-hidden="true" />
              {t('modules.assistant.send')}
            </Button>
          </div>
          {error && (
            <div className="mt-3">
              <Alert tone="error">
                {error}
                <button type="button" className="ml-3 underline font-semibold" onClick={() => void send()}>
                  {t('common.retry')}
                </button>
              </Alert>
            </div>
          )}
          {turns.length > 0 && (
            <div className="mt-3">
              <Button variant="ghost" size="sm" onClick={() => setTurns([])}>
                <Trash2 size={16} aria-hidden="true" />
                {t('modules.assistant.clear')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-sm text-ink-soft">{t('modules.assistant.privacy')}</p>
    </div>
  )
}
