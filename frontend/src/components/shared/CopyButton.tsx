import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import { copyToClipboard } from '@/utils/helpers'
import { cn } from '@/utils/helpers'

/** Small standalone copy button with accessible feedback. */
export function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <>
      <button
        type="button"
        onClick={async () => setCopied(await copyToClipboard(text))}
        aria-label={label ?? `${t('common.copy')}: ${text.slice(0, 60)}`}
        title={t('common.copy')}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg border border-ink/15 bg-surface px-3 py-1.5 text-sm font-medium',
          'hover:bg-lavender-soft/50 transition-colors tap-target',
          className,
        )}
      >
        {copied ? <Check size={16} className="text-[#2E7D5B]" aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        <span aria-hidden="true">{t('common.copy')}</span>
        <span aria-live="polite" className="sr-only">{copied ? t('common.copied') : ''}</span>
      </button>
    </>
  )
}
