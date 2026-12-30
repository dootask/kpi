import { Check, ChevronDown } from 'lucide-react'
import { Select as RadixSelect } from 'radix-ui'
import { twMerge } from 'tailwind-merge'
import { overlayCollisionPadding } from '#/lib/host-layout'

const EMPTY_SENTINEL = '__vt_empty__'

export interface AppSelectOption {
  value: string
  label: string
  dotColor?: string
}

export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled = false,
  variant = 'field',
  className = '',
  id,
}: {
  value: string
  onValueChange: (val: string) => void
  options: Array<AppSelectOption>
  placeholder?: string
  disabled?: boolean
  variant?: 'field' | 'pill'
  className?: string
  id?: string
}) {
  const hasEmptyOption = options.some((opt) => opt.value === '')
  const safeValue =
    value === '' ? (hasEmptyOption ? EMPTY_SENTINEL : '') : value

  const triggerVariantClass =
    variant === 'pill'
      ? 'h-8 pointer-coarse:h-10 rounded-full px-3.5 text-[13px] pointer-coarse:text-sm font-medium'
      : 'w-full h-8 pointer-coarse:h-10 rounded-lg pointer-coarse:rounded-[10px] px-2.5 pointer-coarse:px-3 text-[14px] pointer-coarse:text-[16px]'

  return (
    <RadixSelect.Root
      value={safeValue}
      onValueChange={(next) =>
        onValueChange(next === EMPTY_SENTINEL ? '' : next)
      }
      disabled={disabled}
    >
      <RadixSelect.Trigger
        id={id}
        className={twMerge(
          'vt-select-trigger inline-flex min-w-0 items-center justify-between gap-2 border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[var(--text)] outline-none transition-colors focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] data-[placeholder]:text-[var(--text-3)] data-[state=open]:border-[var(--input-border-focus)] data-[state=open]:bg-[var(--block)] data-[disabled]:opacity-50',
          triggerVariantClass,
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          <RadixSelect.Value placeholder={placeholder} />
        </span>
        <RadixSelect.Icon className="shrink-0 text-[var(--text-3)]">
          <ChevronDown className="h-3.5 w-3.5" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[80] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl bg-[var(--overlay)] p-1 text-[var(--text)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 duration-150"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <RadixSelect.Viewport className="p-0.5">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value
              return (
                <RadixSelect.Item
                  key={itemVal}
                  value={itemVal}
                  className="relative flex cursor-pointer select-none items-center gap-2 rounded-lg py-2 pr-3 pl-8 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)] data-[state=checked]:font-medium data-[state=checked]:text-[var(--primary-text)]"
                >
                  <span className="absolute left-2.5 flex h-4 w-4 items-center justify-center">
                    <RadixSelect.ItemIndicator>
                      <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    </RadixSelect.ItemIndicator>
                  </span>
                  {opt.dotColor && (
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: opt.dotColor }}
                    />
                  )}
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
