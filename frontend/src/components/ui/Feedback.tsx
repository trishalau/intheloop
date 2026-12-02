import { type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Info, Construction } from 'lucide-react'
import { cn } from '@/utils/helpers'

type Tone = 'info' | 'success' | 'warning' | 'error'

const tones: Record<Tone, { wrap: string; icon: ReactNode }> = {
  info: {
    wrap: 'bg-blue-soft/60 border-blue-soft text-ink',
    icon: <Info aria-hidden="true" size={20} className="text-[#2B5AA0] shrink-0 mt-0.5" />,
  },
  success: {
    wrap: 'bg-mint-soft/60 border-mint-soft text-ink',
    icon: <CheckCircle2 aria-hidden="true" size={20} className="text-[#2E7D5B] shrink-0 mt-0.5" />,
  },
  warning: {
    wrap: 'bg-yellow-soft/70 border-yellow-soft text-ink',
    icon: <AlertCircle aria-hidden="true" size={20} className="text-[#8A6D1A] shrink-0 mt-0.5" />,
  },
  error: {
    wrap: 'bg-pink-soft/60 border-pink-soft text-ink',
    icon: <AlertCircle aria-hidden="true" size={20} className="text-[#B0446B] shrink-0 mt-0.5" />,
  },
}

export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: Tone
  title?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2.5 rounded-2xl border p-4 text-sm leading-relaxed', tones[tone].wrap, className)}
    >
      {tones[tone].icon}
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && 'mt-1')}>{children}</div>}
      </div>
    </div>
  )
}

/** Standard "not yet implemented" notice so unavailable features are always clear. */
export function PhaseNotice({ phase, children }: { phase: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-2xl border border-lavender-soft bg-lavender-soft/40 p-4 text-sm leading-relaxed text-ink">
      <Construction aria-hidden="true" size={20} className="shrink-0 mt-0.5 text-purple-deep" />
      <div>
        <p className="font-semibold">{phase}</p>
        {children && <div className="mt-1">{children}</div>}
      </div>
    </div>
  )
}

/** Empty state with icon and guidance text (never a bare blank area). */
export function EmptyState({
  icon,
  title,
  children,
  className,
}: {
  icon?: ReactNode
  title: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink/15 bg-surface/50 px-6 py-10 text-center', className)}>
      {icon && <div aria-hidden="true" className="mb-3 text-ink-soft">{icon}</div>}
      <p className="font-semibold text-ink">{title}</p>
      {children && <p className="mt-1.5 max-w-sm text-sm text-ink-soft">{children}</p>}
    </div>
  )
}
