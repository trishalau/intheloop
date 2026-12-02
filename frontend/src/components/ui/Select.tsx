import { forwardRef, type SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/utils/helpers'

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
}

/** Accessible select: visible label, ≥44px control, large hit area. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, label, id, children, ...props },
  ref,
) {
  const selectId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={selectId} className="mb-1.5 block text-sm font-semibold text-ink">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          className={cn(
            'w-full appearance-none rounded-xl border border-ink/15 bg-white px-4 py-2.5 pr-10',
            'text-base text-ink tap-target cursor-pointer',
            'focus:border-purple-deep transition-colors',
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft"
          size={18}
        />
      </div>
    </div>
  )
})
