import { Check, ChevronDown } from 'lucide-react'
import { Select as RadixSelect } from 'radix-ui'
import { overlayCollisionPadding } from '#/lib/host-layout'

const EMPTY_SENTINEL = '__wh_empty__'

export interface SelectOption {
  value: string
  label: string
}

export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  className = '',
  id,
}: {
  value: string
  onValueChange: (val: string) => void
  options: Array<SelectOption>
  placeholder?: string
  disabled?: boolean
  className?: string
  id?: string
}) {
  const hasEmptyOption = options.some((opt) => opt.value === '')
  const safeValue = value === '' ? (hasEmptyOption ? EMPTY_SENTINEL : '') : value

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
        className={`wh-input flex items-center justify-between gap-2 whitespace-nowrap text-left data-[placeholder]:text-text-3 ${className}`}
      >
        <span className="min-w-0 flex-1 truncate">
          <RadixSelect.Value placeholder={placeholder} />
        </span>
        <RadixSelect.Icon className="shrink-0 text-text-3">
          <ChevronDown className="h-4 w-4" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl bg-overlay p-1 text-foreground"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <RadixSelect.Viewport className="p-0.5">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value
              return (
                <RadixSelect.Item
                  key={itemVal}
                  value={itemVal}
                  className="relative flex cursor-pointer select-none items-center rounded-lg py-2 pr-3 pl-8 text-sm outline-none data-[highlighted]:bg-fill-hover data-[state=checked]:font-medium data-[state=checked]:text-primary-text"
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
