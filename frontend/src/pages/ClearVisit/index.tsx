import { useState } from 'react'
import { CalendarCheck, ListChecks, Plus, Volume2 } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { getModule } from '@/config/modules'
import { useSettings } from '@/contexts/SettingsContext'
import { useActivity } from '@/hooks/useActivity'
import textToSpeechService from '@/services/textToSpeechService'
import storageService from '@/services/storageService'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { TextArea, TextInput } from '@/components/ui/Input'
import { EmptyState, Alert, PhaseNotice } from '@/components/ui/Feedback'
import { cn } from '@/utils/helpers'

const TYPE_KEYS = ['clinic', 'banking', 'government', 'customer-service', 'education', 'workplace'] as const
const STAGE_KEYS = ['before', 'during', 'after'] as const

const NOTES_KEY = 'clear-visit:notes'

export default function ClearVisit() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const { record } = useActivity()
  const mod = getModule('clear-visit')
  const [stage, setStage] = useState<(typeof STAGE_KEYS)[number]>('before')
  const [appointmentType, setAppointmentType] = useState<(typeof TYPE_KEYS)[number]>('clinic')
  const [notes, setNotes] = useState(() => storageService.get<string>(NOTES_KEY, ''))
  const [questions, setQuestions] = useState<string[]>([])
  const [questionDraft, setQuestionDraft] = useState('')
  const [typedResponse, setTypedResponse] = useState('')

  const addQuestion = () => {
    const q = questionDraft.trim()
    if (!q) return
    setQuestions((prev) => [...prev, q])
    setQuestionDraft('')
    record({
      moduleId: 'clear-visit',
      activityType: 'question-added',
      title: 'Added an appointment question',
      description: q.length > 80 ? `${q.slice(0, 80)}…` : q,
    })
  }

  const speakResponse = () => {
    if (!typedResponse.trim()) return
    void textToSpeechService
      .speak(typedResponse, {
        lang: settings.ttsLanguage,
        voiceURI: settings.ttsVoiceURI,
        rate: settings.ttsRate,
      })
      .catch(() => undefined)
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl shrink-0', mod.tint.bg)}>
          <mod.icon size={28} className="text-purple-deep" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-ink">{t('modules.clear-visit.name')}</h2>
          <p className="mt-1 text-ink-soft leading-relaxed">{t('modules.clear-visit.description')}</p>
        </div>
      </div>

      <Alert tone="info">{t('modules.clear-visit.disclaimer')}</Alert>

      {/* Stage tabs */}
      <div role="tablist" aria-label={t('modules.clear-visit.name')} className="grid grid-cols-3 gap-2.5">
        {STAGE_KEYS.map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={stage === key}
            onClick={() => setStage(key)}
            className={cn(
              'rounded-2xl px-3 py-3.5 font-bold tap-target transition-colors border-2 text-sm sm:text-base',
              stage === key ? 'bg-mint-soft border-purple-deep text-ink' : 'bg-surface border-transparent text-ink-soft hover:text-ink',
            )}
          >
            {t(`modules.clear-visit.${key}`)}
          </button>
        ))}
      </div>

      {stage === 'before' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title={t('modules.clear-visit.appointmentType')} />
            <CardContent>
              <Select
                id="cv-type"
                value={appointmentType}
                onChange={(e) => setAppointmentType(e.target.value as (typeof TYPE_KEYS)[number])}
                label={t('modules.clear-visit.appointmentType')}
              >
                {TYPE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {t(`modules.clear-visit.types.${key}`)}
                  </option>
                ))}
              </Select>
            </CardContent>
          </Card>

          <Card>
            <CardHeader title={t('modules.clear-visit.preferences')} />
            <CardContent>
              <ul className="flex flex-col gap-2.5 text-sm">
                {['I lip-read a little — please face me', 'Please write important information down', 'Please speak a little slower'].map(
                  (pref) => (
                    <li key={pref} className="flex items-center gap-3 rounded-xl border border-ink/10 bg-surface/50 px-4 py-3">
                      <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-purple-deep" />
                      {pref}
                    </li>
                  ),
                )}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader title={t('modules.clear-visit.notes')} />
            <CardContent>
              <TextArea
                rows={4}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value)
                  storageService.set(NOTES_KEY, e.target.value)
                }}
                placeholder={t('modules.clear-visit.notesPlaceholder')}
                aria-label={t('modules.clear-visit.notes')}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader title={t('modules.clear-visit.questions')} icon={<ListChecks size={20} aria-hidden="true" className="text-purple-deep" />} />
            <CardContent>
              {questions.length > 0 && (
                <ol className="mb-4 flex flex-col gap-2.5">
                  {questions.map((q, i) => (
                    <li key={q} className="flex items-start gap-3 rounded-xl border border-ink/10 bg-surface/50 px-4 py-3">
                      <span className="font-bold text-purple-deep" aria-hidden="true">
                        {i + 1}.
                      </span>
                      {q}
                    </li>
                  ))}
                </ol>
              )}
              <div className="flex items-stretch gap-2">
                <TextInput
                  value={questionDraft}
                  onChange={(e) => setQuestionDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addQuestion()
                  }}
                  placeholder={t('modules.clear-visit.questionsPlaceholder')}
                  aria-label={t('modules.clear-visit.questions')}
                />
                <Button onClick={addQuestion} disabled={!questionDraft.trim()} aria-label={t('modules.clear-visit.addQuestion')}>
                  <Plus size={18} aria-hidden="true" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {stage === 'during' && (
        <div className="flex flex-col gap-4">
          <PhaseNotice phase={t('modules.clear-visit.captionsEmpty')} />
          <Card>
            <CardHeader title={t('modules.clear-visit.captions')} />
            <CardContent>
              <div className="min-h-32 rounded-2xl bg-surface p-6 text-xl font-semibold text-ink" aria-live="polite">
                <EmptyState title={t('modules.clear-visit.captionsEmpty')} />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader title={t('modules.clear-visit.typedResponse')} />
            <CardContent>
              <TextArea
                rows={3}
                value={typedResponse}
                onChange={(e) => setTypedResponse(e.target.value)}
                placeholder={t('modules.clear-visit.typedResponsePlaceholder')}
                aria-label={t('modules.clear-visit.typedResponse')}
              />
              <div className="mt-3">
                <Button onClick={speakResponse} disabled={!typedResponse.trim()}>
                  <Volume2 size={18} aria-hidden="true" />
                  {t('common.speak')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {stage === 'after' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title={t('modules.clear-visit.summary')} icon={<CalendarCheck size={20} aria-hidden="true" className="text-purple-deep" />} />
            <CardContent>
              <EmptyState title={t('modules.clear-visit.summaryEmpty')} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title={t('modules.clear-visit.followUp')} />
            <CardContent>
              <EmptyState title={t('modules.clear-visit.followUpEmpty')} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title={t('modules.clear-visit.actions')} />
            <CardContent>
              <EmptyState title={t('modules.clear-visit.actionsEmpty')} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title={t('modules.clear-visit.savedNotes')} />
            <CardContent>
              {notes.trim() ? (
                <p className="whitespace-pre-wrap rounded-2xl bg-surface p-4 text-ink">{notes}</p>
              ) : (
                <EmptyState title={t('modules.clear-visit.savedNotesEmpty')} />
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
