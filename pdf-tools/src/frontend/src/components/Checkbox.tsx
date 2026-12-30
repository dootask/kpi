import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: React.ReactNode
  disabled?: boolean
  className?: string
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
  className,
}: CheckboxProps) {
  return (
    <label
      className={cn(
        'inline-flex items-start gap-2.5 select-none',
        disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer',
        className,
      )}
    >
      <span className="flex h-5 shrink-0 items-center">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={cn(
            'flex h-4 w-4 items-center justify-center rounded-[5px] border transition-colors',
            checked
              ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
              : 'border-[var(--text-4)] bg-[var(--block)] text-transparent hover:border-[var(--brand)]',
          )}
        >
          <Check className="h-3 w-3 stroke-[3]" />
        </button>
      </span>
      <span className="text-[13px] leading-5 text-[var(--text)]">{label}</span>
    </label>
  )
}
