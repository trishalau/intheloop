import { cn } from '@/utils/helpers'

interface StatusPillProps {
  state: 'on' | 'off' | 'error' | 'idle'
  pulse?: boolean
  children: React.ReactNode
  className?: string
}

/** Status indicator with icon-shape (not colour-only) differentiation. */
export function StatusPill({ state, pulse, children, className }: StatusPillProps) {
  const styles = {
    on: 'bg-mint-soft/70 text-ink border-mint-soft',
    off: 'bg-surface text-ink-soft border-ink/10',
    error: 'bg-pink-soft/70 text-ink border-pink-soft',
    idle: 'bg-surface text-ink-soft border-ink/10',
  }[state]

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold',
        styles,
        className,
      )}
    >
      <span aria-hidden="true" className="relative grid place-items-center">
        {state === 'on' && (
          <span className={cn('h-2.5 w-2.5 rounded-full bg-[#2E7D5B]', pulse && 'animate-ping absolute')} />
        )}
        {state === 'on' && <span className="h-2.5 w-2.5 rounded-full bg-[#2E7D5B]" />}
        {state === 'off' && <span className="h-2.5 w-2.5 rounded-full border-2 border-ink-soft" />}
        {state === 'error' && <span className="h-2.5 w-2.5 rounded-full bg-[#C0392B]" />}
        {state === 'idle' && <span className="h-2.5 w-2.5 rounded-full bg-ink-soft/40" />}
      </span>
      {children}
      <span className="sr-only">
        {state === 'on' ? '(active)' : state === 'error' ? '(problem)' : '(inactive)'}
      </span>
    </span>
  )
}
