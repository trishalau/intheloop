import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '@/utils/helpers'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
type Size = 'sm' | 'md' | 'lg'

const variants: Record<Variant, string> = {
  primary: 'bg-purple-deep text-white hover:bg-[#61439a] active:bg-[#553a8b] shadow-sm',
  secondary: 'bg-surface text-ink border border-ink/15 hover:bg-lavender-soft/50 active:bg-lavender-soft',
  ghost: 'bg-transparent text-ink-soft hover:bg-surface hover:text-ink',
  danger: 'bg-[#C0392B] text-white hover:bg-[#A93226] shadow-sm',
  success: 'bg-[#2E7D5B] text-white hover:bg-[#276B4E] shadow-sm',
}

const sizes: Record<Size, string> = {
  sm: 'px-3 py-1.5 text-sm gap-1.5',
  md: 'px-4 py-2.5 text-base gap-2',
  lg: 'px-6 py-3.5 text-lg gap-2.5',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

/** App-wide button: ≥44px tap targets, visible focus, icon + label friendly. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex items-center justify-center rounded-xl font-semibold transition-colors',
        'tap-target select-none',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  )
})
