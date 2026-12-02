import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/utils/helpers'

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TextInput({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          'w-full rounded-xl border border-ink/15 bg-white px-4 py-2.5 text-base text-ink',
          'placeholder:text-ink-soft/70 focus:border-purple-deep transition-colors tap-target',
          className,
        )}
        {...props}
      />
    )
  },
)

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextArea({ className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(
          'w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-base text-ink',
          'placeholder:text-ink-soft/70 focus:border-purple-deep transition-colors resize-y',
          className,
        )}
        {...props}
      />
    )
  },
)

interface FieldProps {
  label: string
  htmlFor?: string
  hint?: string
  children: React.ReactNode
  className?: string
}

export function Field({ label, htmlFor, hint, children, className }: FieldProps) {
  return (
    <div className={cn('w-full', className)}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
      </label>
      {children}
      {hint && (
        <p className="mt-1.5 text-sm text-ink-soft" id={htmlFor ? `${htmlFor}-hint` : undefined}>
          {hint}
        </p>
      )}
    </div>
  )
}
