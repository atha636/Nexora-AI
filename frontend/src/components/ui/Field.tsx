import { Eye, EyeOff } from 'lucide-react'
import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'

export const inputClass =
  'w-full rounded-lg border border-line bg-navy-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-electric focus:outline-none disabled:opacity-60'

function Wrapper({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-300">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}

export const TextField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; /** A tighter box, for sign-in style forms. */ compact?: boolean }
>(function TextField({ label, error, compact, className, ...props }, ref) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const isPassword = props.type === 'password'
  const size = compact ? '!py-1.5 !text-[13px]' : ''
  return (
    <Wrapper id={id} label={label} error={error}>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${inputClass} ${size} ${isPassword ? 'pr-10' : ''} ${className ?? ''}`}
          {...props}
          type={isPassword && shown ? 'text' : props.type}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-slate-400 hover:text-white focus-visible:text-white focus-visible:outline-none"
          >
            {shown ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
          </button>
        )}
      </div>
    </Wrapper>
  )
})

export const SelectField = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string }
>(function SelectField({ label, error, children, ...props }, ref) {
  const id = useId()
  return (
    <Wrapper id={id} label={label} error={error}>
      <select ref={ref} id={id} aria-invalid={!!error} className={inputClass} {...props}>
        {children}
      </select>
    </Wrapper>
  )
})