import { Check, ChevronDown } from 'lucide-react'
import { Select as RadixSelect } from 'radix-ui'
import { overlayCollisionPadding } from '@/lib/host-layout'

const EMPTY_SENTINEL = '__tb_empty__'

export interface SelectOption {
  value: string
  label: string
}

export interface AppSelectProps {
  value: string
  onValueChange: (val: string) => void
  options: Array<SelectOption>
  placeholder?: string
  disabled?: boolean
  variant?: 'field' | 'pill' | 'compact'
  active?: boolean
  className?: string
  id?: string
}

export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled = false,
  variant = 'field',
  active,
  className = '',
  id,
}: AppSelectProps) {
  const hasEmptyOption = options.some((opt) => opt.value === '')
  const safeValue = value === '' ? (hasEmptyOption ? EMPTY_SENTINEL : '') : value
  const isPillActive =
    variant === 'pill' && (active ?? (value !== '' && value !== 'all'))

  const triggerClass =
    variant === 'pill'
      ? `inline-flex h-9 md:h-8 pointer-coarse:h-10 items-center justify-between gap-1.5 rounded-full px-3 text-xs font-medium outline-none transition-colors whitespace-nowrap select-none disabled:opacity-50 data-[placeholder]:text-[var(--text-3)] ${
          isPillActive
            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
            : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]'
        } ${className}`
      : variant === 'compact'
        ? `inline-flex h-8 md:h-7 pointer-coarse:h-9 items-center justify-between gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text)] outline-none transition-colors hover:bg-[var(--fill-hover)] data-[placeholder]:text-[var(--text-3)] disabled:opacity-50 ${className}`
        : `inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] px-3 text-[16px] md:text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none transition-colors border-[1.5px] border-transparent hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] data-[state=open]:border-[var(--input-border-focus)] data-[state=open]:bg-[var(--block)] data-[placeholder]:text-[var(--text-3)] disabled:opacity-50 ${className}`

  return (
    <RadixSelect.Root
      value={safeValue}
      onValueChange={(next) =>
        onValueChange(hasEmptyOption && next === EMPTY_SENTINEL ? '' : next)
      }
      disabled={disabled}
    >
      <RadixSelect.Trigger id={id} className={triggerClass}>
        <span className="min-w-0 flex-1 truncate text-left">
          <RadixSelect.Value placeholder={placeholder} />
        </span>
        <RadixSelect.Icon className="shrink-0">
          <ChevronDown
            className={
              variant === 'pill'
                ? `h-3.5 w-3.5 ${isPillActive ? 'text-[var(--primary-text)]' : 'text-[var(--text-3)]'}`
                : 'h-3.5 w-3.5 text-[var(--text-3)]'
            }
          />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[90] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl bg-[var(--overlay)] p-1 text-[var(--text)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 duration-150"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <RadixSelect.Viewport className="max-h-68 p-0.5">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value
              return (
                <RadixSelect.Item
                  key={itemVal}
                  value={itemVal}
                  className="relative flex cursor-pointer select-none items-center rounded-lg py-1.5 pointer-coarse:py-2.5 pr-3 pl-8 text-xs md:text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)] data-[state=checked]:font-medium data-[state=checked]:text-[var(--primary-text)]"
                >
                  <span className="absolute left-2.5 flex h-4 w-4 items-center justify-center">
                    <RadixSelect.ItemIndicator>
                      <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    </RadixSelect.ItemIndicator>
                  </span>
                  <RadixSelect.ItemText>{opt.label}</RadixSelect.ItemText>
                </RadixSelect.Item>
              )
            })}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  )
}
