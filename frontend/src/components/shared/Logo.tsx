import { cn } from '@/utils/helpers'

/** The intheloop. mark: interconnected loops + wordmark. */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={className}
      focusable="false"
    >
      <g fill="none" stroke="#7250A8" strokeWidth="5" strokeLinecap="round">
        <circle cx="24" cy="32" r="16" />
        <circle cx="40" cy="32" r="16" opacity="0.55" />
      </g>
      <circle cx="32" cy="32" r="4.5" fill="#7250A8" />
    </svg>
  )
}

export function Wordmark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={size} />
      <span className="text-xl font-extrabold tracking-tight text-ink">
        intheloop<span className="text-purple-deep">.</span>
      </span>
    </span>
  )
}
