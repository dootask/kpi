import { Check, ChevronDown } from 'lucide-react'
import { Select as RadixSelect } from 'radix-ui'
import { overlayCollisionPadding } from '@/lib/host-layout'

const EMPTY_SENTINEL = '__oc_empty__'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface AppSelectProps {
  value: string
  onValueChange: (val: string) => void
  options: Array<SelectOption>
  placeholder?: string
  disabled?: boolean
  variant?: 'field' | 'pill'
  className?: string
  id?: string
}

export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  variant = 'field',
  className = '',
  id,
}: AppSelectProps) {
  const hasEmptyOption = options.some((o) => o.value === '')
  const safeValue =
    value === '' ? (hasEmptyOption ? EMPTY_SENTINEL : '') : value

  const triggerClass =
    variant === 'pill'
      ? 'inline-flex h-10 md:h-8 min-w-0 items-center justify-between gap-1.5 whitespace-nowrap rounded-full border border-transparent bg-[var(--fill)] px-3 text-xs font-medium text-foreground data-[placeholder]:text-[var(--text-3)] transition-colors outline-none hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] data-[state=open]:border-[var(--input-border-focus)] data-[state=open]:bg-[var(--block)] disabled:cursor-not-allowed disabled:opacity-50'
      : 'flex h-10 md:h-8 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] md:rounded-lg border-[1.5px] border-transparent bg-[var(--fill)] px-3 text-left text-[16px] md:text-[13px] text-foreground data-[placeholder]:text-[var(--text-3)] transition-colors outline-none hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] data-[state=open]:border-[var(--input-border-focus)] data-[state=open]:bg-[var(--block)] disabled:cursor-not-allowed disabled:opacity-50'

  return (
    <RadixSelect.Root
      value={safeValue}
      onValueChange={(next) =>
        onValueChange(next === EMPTY_SENTINEL ? '' : next)
      }
      disabled={disabled}
    >
      <RadixSelect.Trigger id={id} className={`${triggerClass} ${className}`}>
        <span className="min-w-0 flex-1 truncate">
          <RadixSelect.Value placeholder={placeholder ?? '--'} />
        </span>
        <RadixSelect.Icon className="shrink-0 text-text-3">
          <ChevronDown
            className={variant === 'pill' ? 'h-3.5 w-3.5' : 'h-4 w-4'}
          />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[80] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl bg-[var(--overlay)] p-1 text-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <RadixSelect.Viewport className="p-0.5">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value
              return (
                <RadixSelect.Item
                  key={itemVal}
                  value={itemVal}
                  disabled={opt.disabled}
                  className="relative flex cursor-pointer select-none items-center rounded-lg py-2 pr-3 pl-8 text-[13px] outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-fill-hover data-[state=checked]:font-medium data-[state=checked]:text-primary-text"
                >
                  <span className="absolute left-2.5 flex h-4 w-4 items-center justify-center">
                    <RadixSelect.ItemIndicator>
                      <Check className="h-3.5 w-3.5 text-primary-text" />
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
